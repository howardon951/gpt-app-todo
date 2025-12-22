import "dotenv/config";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { createServer } from "node:http";
import { registerResources, registerTools } from "./tools.js";

const MCP_PORT = Number(process.env.PORT ?? 8787);

// Create an MCP server with implementation details
const getServer = () => {
  const server = new McpServer(
    { name: "marketing-page-mcp", version: "1.0.0" },
    { capabilities: {} }
  );

  registerResources(server);
  registerTools(server);

  return server;
};

// Create HTTP server (stateless mode)
const httpServer = createServer(async (req, res) => {
  if (!req.url) {
    res.writeHead(400).end("Missing URL");
    return;
  }

  const url = new URL(req.url, `http://${req.headers.host ?? "localhost"}`);
  const { pathname } = url;
  const { method } = req;

  // CORS preflight
  if (method === "OPTIONS" && pathname === "/mcp") {
    res.writeHead(204, {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "content-type",
    });
    res.end();
    return;
  }

  // Health check
  if (method === "GET" && pathname === "/") {
    res
      .writeHead(200, { "content-type": "text/plain" })
      .end("Marketing Page MCP Server");
    return;
  }

  // MCP POST endpoint
  if (pathname === "/mcp" && method === "POST") {
    console.log("MCP POST request");

    res.setHeader("Access-Control-Allow-Origin", "*");

    const server = getServer();
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined, // Stateless mode
    });

    try {
      await server.connect(transport);

      // Log MCP methods
      const originalOnMessage = transport.onmessage;
      transport.onmessage = (message, extra) => {
        if (message.method) {
          console.log(`  → ${message.method}`);
        }
        originalOnMessage?.(message, extra);
      };

      await transport.handleRequest(req, res);

      res.on("close", () => {
        console.log("Request closed");
        transport.close();
        server.close();
      });
    } catch (error) {
      console.error("Error handling MCP request:", error);
      if (!res.headersSent) {
        res.writeHead(500, { "content-type": "application/json" }).end(
          JSON.stringify({
            jsonrpc: "2.0",
            error: { code: -32603, message: "Internal server error" },
            id: null,
          })
        );
      }
    }
    return;
  }

  // GET/DELETE not allowed in stateless mode
  if (pathname === "/mcp" && (method === "GET" || method === "DELETE")) {
    console.log(`MCP ${method} request - Method not allowed`);
    res.writeHead(405, { "content-type": "application/json" }).end(
      JSON.stringify({
        jsonrpc: "2.0",
        error: { code: -32000, message: "Method not allowed." },
        id: null,
      })
    );
    return;
  }

  res.writeHead(404).end("Not Found");
});

httpServer.listen(MCP_PORT, () => {
  console.log(
    `Marketing Page MCP Server listening on http://localhost:${MCP_PORT}/mcp`
  );
});

// Handle server shutdown
process.on("SIGINT", async () => {
  console.log("Shutting down server...");
  process.exit(0);
});
