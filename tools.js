import { readFileSync } from "node:fs";
import { z } from "zod";
import { createToolResult, todoStore, withDedupe } from "./store.js";

const todoHtml = readFileSync("public/todo-widget.html", "utf8");

// Register resources
export const registerResources = (server) => {
  server.registerResource(
    "todo-widget",
    "ui://widget/todo.html",
    {
      title: "Todo Widget",
      description: "Interactive todo list widget",
      mimeType: "text/html+skybridge",
    },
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
};

// Register tools
export const registerTools = (server) => {
  // Add todo tool
  server.registerTool(
    "add_todo",
    {
      title: "Add Todo",
      description: "Creates a todo item with the given title.",
      inputSchema: {
        title: z.string().min(1).describe("Title of the todo item"),
      },
      _meta: {
        "openai/outputTemplate": "ui://widget/todo.html",
        "openai/toolInvocation/invoking": "Adding todo",
        "openai/toolInvocation/invoked": "Added todo",
      },
    },
    withDedupe("add_todo", async ({ title }) => {
      console.log(`add_todo called with title: ${title}`);

      const trimmed = title?.trim?.() ?? "";
      if (!trimmed) {
        return createToolResult("Missing title.");
      }

      const todo = todoStore.add(trimmed);
      return createToolResult(`Added "${todo.title}".`);
    })
  );

  // Complete todo tool
  server.registerTool(
    "complete_todo",
    {
      title: "Complete Todo",
      description: "Marks a todo as done by id.",
      inputSchema: {
        id: z.string().min(1).describe("ID of the todo item to complete"),
      },
      _meta: {
        "openai/outputTemplate": "ui://widget/todo.html",
        "openai/toolInvocation/invoking": "Completing todo",
        "openai/toolInvocation/invoked": "Completed todo",
      },
    },
    withDedupe("complete_todo", async ({ id }) => {
      console.log(`complete_todo called with id: ${id}`);

      if (!id) {
        return createToolResult("Missing todo id.");
      }

      const todo = todoStore.complete(id);
      if (!todo) {
        return createToolResult(`Todo ${id} was not found.`);
      }

      return createToolResult(`Completed "${todo.title}".`);
    })
  );
};
