import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { createServer } from "node:http";
import { runWithSession } from "./store.js";
import { registerAll } from "./tools.js";

const port = Number(process.env.PORT ?? 8787);
const MCP_PATH = "/mcp";
const MCP_METHODS = new Set(["POST", "GET", "DELETE"]);

// ============ MCP Server Factory ============
const createTodoServer = () => {
  const server = new McpServer({ name: "todo-app", version: "0.1.0" });
  registerAll(server);
  return server;
};

// ============ HTTP Server ============
const httpServer = createServer(async (req, res) => {
  if (!req.url) {
    res.writeHead(400).end("Missing URL");
    return;
  }

  const url = new URL(req.url, `http://${req.headers.host ?? "localhost"}`);
  const { pathname } = url;
  const { method } = req;

  // CORS preflight
  if (method === "OPTIONS" && pathname === MCP_PATH) {
    res.writeHead(204, {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
      "Access-Control-Allow-Headers": "content-type, mcp-session-id",
      "Access-Control-Expose-Headers": "Mcp-Session-Id",
    });
    res.end();
    return;
  }

  // Health check
  if (method === "GET" && pathname === "/") {
    res.writeHead(200, { "content-type": "text/plain" }).end("Todo MCP server");
    return;
  }

  // MCP requests
  if (pathname === MCP_PATH && MCP_METHODS.has(method)) {
    const sessionId = req.headers["mcp-session-id"] ?? "no-session";

    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Expose-Headers", "Mcp-Session-Id");

    const server = createTodoServer();
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });

    res.on("close", () => {
      transport.close();
      server.close();
    });

    try {
      await runWithSession(sessionId, async () => {
        await server.connect(transport);

        // 包裝 onmessage 來 log MCP 方法（必須在 connect 後設置）
        const originalOnMessage = transport.onmessage;
        transport.onmessage = (message, extra) => {
          if (message.method) {
            console.log(`  → ${message.method}`);
          }
          originalOnMessage?.(message, extra);
        };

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
