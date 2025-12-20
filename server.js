import "dotenv/config";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { createClient } from "@supabase/supabase-js";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { z } from "zod";

// 讀取 Todo Widget HTML 檔案
const todoHtml = readFileSync("public/todo-widget.html", "utf8");

// 定義工具的輸入 Schema（含詳細描述）
const addTodoInputSchema = {
  title: z
    .string()
    .min(1)
    .describe(
      "The task title, e.g. 'Buy groceries', 'Call mom', or 'Finish report'"
    ),
};

const completeTodoInputSchema = {
  id: z
    .string()
    .min(1)
    .describe("The unique identifier of the todo item to mark as complete"),
};

// Supabase client（全域清單）
const supabaseUrl = process.env.SUPABASE_URL ?? "";
const supabaseKey = process.env.SUPABASE_PUBLISHABLE_KEY ?? "";
if (!supabaseUrl || !supabaseKey) {
  throw new Error(
    "Missing SUPABASE_URL or SUPABASE_PUBLISHABLE_KEY environment variables."
  );
}
const supabase = createClient(supabaseUrl, supabaseKey);

// 回覆 todos 的輔助函式
const replyWithTodos = (tasks, message) => ({
  content: message ? [{ type: "text", text: message }] : [],
  structuredContent: { tasks },
});

async function fetchTodos() {
  const { data, error } = await supabase
    .from("todos")
    .select("id, title, completed, created_at, updated_at")
    .order("created_at", { ascending: true });
  if (error) throw error;
  return data ?? [];
}

async function insertTodo(title) {
  const { data, error } = await supabase
    .from("todos")
    .insert({ title })
    .select("id, title, completed, created_at, updated_at")
    .single();
  if (error) throw error;
  return data;
}

async function markTodoComplete(id) {
  const { data, error } = await supabase
    .from("todos")
    .update({ completed: true, updated_at: new Date().toISOString() })
    .eq("id", id)
    .select("id, title, completed, created_at, updated_at")
    .single();
  if (error) throw error;
  return data;
}

// 建立 MCP Server 的工廠函式
function createTodoServer() {
  const server = new McpServer({ name: "todo-app", version: "0.1.0" });

  // 註冊 UI 資源（Widget）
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

  // 註冊「新增 Todo」工具
  server.registerTool(
    "add_todo",
    {
      title: "Add todo",
      description: `Use this when the user wants to add a task, reminder, or item to their personal to-do list. 
Examples: "add buy milk to my todos", "remind me to call mom", "I need to remember to finish the report".
Do NOT use for: calendar events with specific times, alarms, project management tools like Jira/Asana, or note-taking.`,
      inputSchema: addTodoInputSchema,
      annotations: {
        readOnlyHint: false, // 會修改資料
        destructiveHint: false, // 不是破壞性操作
        openWorldHint: false, // 不會發送到外部系統
      },
      _meta: {
        "openai/outputTemplate": "ui://widget/todo.html",
        "openai/toolInvocation/invoking": "Adding todo",
        "openai/toolInvocation/invoked": "Added todo",
      },
    },
    async (args) => {
      const title = args?.title?.trim?.() ?? "";
      if (!title) return replyWithTodos([], "Missing title.");
      try {
        const todo = await insertTodo(title);
        const tasks = await fetchTodos();
        return replyWithTodos(tasks, `Added "${todo.title}".`);
      } catch (error) {
        console.error("Error adding todo:", error);
        return replyWithTodos([], "Failed to add todo.");
      }
    }
  );

  // 註冊「完成 Todo」工具
  server.registerTool(
    "complete_todo",
    {
      title: "Complete todo",
      description: `Use this when the user wants to mark a task as done or completed in their to-do list.
The user must have previously added the task. Requires the task ID from the todo list.
Examples: "mark buy milk as done", "I finished the report", "complete my first task".`,
      inputSchema: completeTodoInputSchema,
      annotations: {
        readOnlyHint: false, // 會修改資料
        destructiveHint: false, // 標記完成不是破壞性操作
        openWorldHint: false, // 不會發送到外部系統
      },
      _meta: {
        "openai/outputTemplate": "ui://widget/todo.html",
        "openai/toolInvocation/invoking": "Completing todo",
        "openai/toolInvocation/invoked": "Completed todo",
      },
    },
    async (args) => {
      const id = args?.id;
      if (!id) return replyWithTodos([], "Missing todo id.");
      try {
        const todo = await markTodoComplete(id);
        const tasks = await fetchTodos();
        return replyWithTodos(tasks, `Completed "${todo.title}".`);
      } catch (error) {
        const message =
          error?.code === "PGRST116"
            ? `Todo ${id} was not found.`
            : "Failed to complete todo.";
        console.error("Error completing todo:", error);
        return replyWithTodos([], message);
      }
    }
  );

  // 註冊「查看 Todo」工具
  server.registerTool(
    "list_todos",
    {
      title: "List todos",
      description: `Use this when the user wants to see, view, or check their to-do list or pending tasks.
Examples: "show my todos", "what's on my list", "what do I need to do", "any pending tasks?".
Do NOT use for: creating new tasks (use add_todo instead).`,
      inputSchema: {},
      annotations: {
        readOnlyHint: true, // 只讀取資料
        destructiveHint: false,
        openWorldHint: false,
      },
      _meta: {
        "openai/outputTemplate": "ui://widget/todo.html",
        "openai/toolInvocation/invoking": "Loading todos",
        "openai/toolInvocation/invoked": "Loaded todos",
      },
    },
    async () => {
      try {
        const tasks = await fetchTodos();
        if (tasks.length === 0) {
          return replyWithTodos(tasks, "Your todo list is empty.");
        }
        const pending = tasks.filter((t) => !t.completed).length;
        const completed = tasks.filter((t) => t.completed).length;
        return replyWithTodos(
          tasks,
          `You have ${pending} pending and ${completed} completed tasks.`
        );
      } catch (error) {
        console.error("Error listing todos:", error);
        return replyWithTodos([], "Failed to load todos.");
      }
    }
  );

  return server;
}

// 設定伺服器埠號
const port = Number(process.env.PORT ?? 8787);
const MCP_PATH = "/mcp";

// 建立 HTTP 伺服器
const httpServer = createServer(async (req, res) => {
  if (!req.url) {
    res.writeHead(400).end("Missing URL");
    return;
  }

  const url = new URL(req.url, `http://${req.headers.host ?? "localhost"}`);

  // 檢查是否為 MCP 相關路徑
  const isMcpPath =
    url.pathname === MCP_PATH || url.pathname.startsWith(MCP_PATH + "/");

  // 處理 CORS 預檢請求（所有 MCP 路徑）
  if (req.method === "OPTIONS" && isMcpPath) {
    res.writeHead(204, {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "POST, GET, DELETE, OPTIONS",
      "Access-Control-Allow-Headers":
        "content-type, mcp-session-id, accept, authorization",
      "Access-Control-Expose-Headers": "Mcp-Session-Id",
    });
    res.end();
    return;
  }

  // 健康檢查端點（支援多種路徑）
  if (
    req.method === "GET" &&
    (url.pathname === "/" || url.pathname === "/get")
  ) {
    res
      .writeHead(200, {
        "Content-Type": "text/plain",
        "Access-Control-Allow-Origin": "*",
      })
      .end("Todo MCP server");
    return;
  }

  // 處理 MCP 請求（所有 MCP 路徑）
  const MCP_METHODS = new Set(["POST", "GET", "DELETE"]);
  if (isMcpPath && req.method && MCP_METHODS.has(req.method)) {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Expose-Headers", "Mcp-Session-Id");

    const server = createTodoServer();
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined, // stateless mode
      enableJsonResponse: false, // ChatGPT 需要 SSE 格式 (text/event-stream)
    });

    res.on("close", () => {
      transport.close();
      server.close();
    });

    try {
      await server.connect(transport);
      await transport.handleRequest(req, res);
    } catch (error) {
      console.error("Error handling MCP request:", error);
      if (!res.headersSent) {
        res.writeHead(500).end("Internal server error");
      }
    }
    return;
  }

  // 404 處理
  res.writeHead(404).end("Not Found");
});

// 啟動伺服器
httpServer.listen(port, () => {
  console.log(
    `Todo MCP server listening on http://localhost:${port}${MCP_PATH}`
  );
});
