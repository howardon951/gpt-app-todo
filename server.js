import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { AsyncLocalStorage } from "node:async_hooks";
import { createHash } from "node:crypto";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { z } from "zod";

const todoHtml = readFileSync("public/todo-widget.html", "utf8");

const addTodoInputSchema = {
  title: z.string().min(1),
};

const completeTodoInputSchema = {
  id: z.string().min(1),
};

let todos = [];
let nextId = 1;

// Store per-request context (session id) across async tool handlers.
const requestContext = new AsyncLocalStorage();
// Dedupe retries within a short window to avoid duplicate tool side effects.
const TOOL_DEDUPE_TTL_MS = 3000;
// Cache recent tool results to make retries idempotent.
const recentToolCalls = new Map();

const replyWithTodos = (message) => ({
  content: message ? [{ type: "text", text: message }] : [],
  structuredContent: { tasks: todos },
});

const getDedupeKey = (toolName, args) => {
  // Use session id + tool args to identify retries of the same call.
  const sessionId = requestContext.getStore()?.sessionId ?? "no-session";
  const payload = JSON.stringify(args ?? {});
  const hash = createHash("sha256")
    .update(`${toolName}|${sessionId}|${payload}`)
    .digest("hex");
  return `${toolName}:${hash}`;
};

const getCachedResult = (key) => {
  // Drop expired entries and return cached result if still valid.
  const entry = recentToolCalls.get(key);
  if (!entry) return null;
  if (entry.expiresAt < Date.now()) {
    recentToolCalls.delete(key);
    return null;
  }
  return entry.result;
};

const setCachedResult = (key, result) => {
  // Store a short-lived result for deduping retried calls.
  recentToolCalls.set(key, { result, expiresAt: Date.now() + TOOL_DEDUPE_TTL_MS });
};

function createTodoServer() {
  const server = new McpServer({ name: "todo-app", version: "0.1.0" });

  server.registerResource(
    "todo-widget",
    "ui://widget/todo.html",
    {},
    async () => ({
      contents: [
        {
          uri: "ui://widget/todo.html",
          mimeType: "text/html+skybridge",
          text: todoHtml,
          _meta: { "openai/widgetPrefersBorder": true },
        },
      ],
    })
  );

  server.registerTool(
    "add_todo",
    {
      title: "Add todo",
      description: "Creates a todo item with the given title.",
      inputSchema: addTodoInputSchema,
      _meta: {
        "openai/outputTemplate": "ui://widget/todo.html",
        "openai/toolInvocation/invoking": "Adding todo",
        "openai/toolInvocation/invoked": "Added todo",
      },
    },
    async (args) => {
      console.log("add_todo called", { args });
      const dedupeKey = getDedupeKey("add_todo", args);
      const cached = getCachedResult(dedupeKey);
      if (cached) {
        console.log("add_todo deduped", { dedupeKey });
        return cached;
      }
      const title = args?.title?.trim?.() ?? "";
      if (!title) {
        const result = replyWithTodos("Missing title.");
        setCachedResult(dedupeKey, result);
        return result;
      }
      const todo = { id: `todo-${nextId++}`, title, completed: false };
      todos = [...todos, todo];
      console.log("add_todo stored", { todo, count: todos.length });
      const result = replyWithTodos(`Added "${todo.title}".`);
      setCachedResult(dedupeKey, result);
      return result;
    }
  );

  server.registerTool(
    "complete_todo",
    {
      title: "Complete todo",
      description: "Marks a todo as done by id.",
      inputSchema: completeTodoInputSchema,
      _meta: {
        "openai/outputTemplate": "ui://widget/todo.html",
        "openai/toolInvocation/invoking": "Completing todo",
        "openai/toolInvocation/invoked": "Completed todo",
      },
    },
    async (args) => {
      console.log("complete_todo called", { args });
      const id = args?.id;
      if (!id) return replyWithTodos("Missing todo id.");
      const todo = todos.find((task) => task.id === id);
      if (!todo) {
        return replyWithTodos(`Todo ${id} was not found.`);
      }

      todos = todos.map((task) =>
        task.id === id ? { ...task, completed: true } : task
      );
      console.log("complete_todo stored", { id, count: todos.length });

      return replyWithTodos(`Completed "${todo.title}".`);
    }
  );

  return server;
}

const port = Number(process.env.PORT ?? 8787);
const MCP_PATH = "/mcp";

const httpServer = createServer(async (req, res) => {
  if (!req.url) {
    res.writeHead(400).end("Missing URL");
    return;
  }

  const url = new URL(req.url, `http://${req.headers.host ?? "localhost"}`);

  if (req.method === "OPTIONS" && url.pathname === MCP_PATH) {
    res.writeHead(204, {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
      "Access-Control-Allow-Headers": "content-type, mcp-session-id",
      "Access-Control-Expose-Headers": "Mcp-Session-Id",
    });
    res.end();
    return;
  }

  if (req.method === "GET" && url.pathname === "/") {
    res.writeHead(200, { "content-type": "text/plain" }).end("Todo MCP server");
    return;
  }

  const MCP_METHODS = new Set(["POST", "GET", "DELETE"]);
  if (url.pathname === MCP_PATH && req.method && MCP_METHODS.has(req.method)) {
    const sessionId = req.headers["mcp-session-id"] ?? "no-session";
    console.log("MCP request", {
      method: req.method,
      path: url.pathname,
      sessionId,
    });
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Expose-Headers", "Mcp-Session-Id");

    const server = createTodoServer();
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined, // stateless mode
      enableJsonResponse: true,
    });

    res.on("close", () => {
      transport.close();
      server.close();
    });

    try {
      await requestContext.run({ sessionId }, async () => {
        await server.connect(transport);
        await transport.handleRequest(req, res);
      });
    } catch (error) {
      console.error("Error handling MCP request:", error);
      if (!res.headersSent) {
        res.writeHead(500).end("Internal server error");
      }
    }
    return;
  }

  res.writeHead(404).end("Not Found");
});

httpServer.listen(port, () => {
  console.log(
    `Todo MCP server listening on http://localhost:${port}${MCP_PATH}`
  );
});
