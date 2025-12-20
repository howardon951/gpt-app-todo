import { readFileSync } from "node:fs";
import { z } from "zod";
import { createResponse, todoStore, withDedupe } from "./store.js";

const todoHtml = readFileSync("public/todo-widget.html", "utf8");

// ============ Widget Resource ============
const todoWidgetResource = {
  name: "todo-widget",
  uri: "ui://widget/todo.html",
  handler: async () => ({
    contents: [
      {
        uri: "ui://widget/todo.html",
        mimeType: "text/html+skybridge",
        text: todoHtml,
        _meta: { "openai/widgetPrefersBorder": true },
      },
    ],
  }),
};

// ============ Tools ============
const addTodoTool = {
  name: "add_todo",
  config: {
    title: "Add todo",
    description: "Creates a todo item with the given title.",
    inputSchema: { title: z.string().min(1) },
    _meta: {
      "openai/outputTemplate": "ui://widget/todo.html",
      "openai/toolInvocation/invoking": "Adding todo",
      "openai/toolInvocation/invoked": "Added todo",
    },
  },
  handler: withDedupe("add_todo", async (args) => {
    console.log("Tools: add_todo called", { args });
    const title = args?.title?.trim?.() ?? "";
    if (!title) return createResponse("Missing title.");
    const todo = todoStore.add(title);
    return createResponse(`Added "${todo.title}".`);
  }),
};

const completeTodoTool = {
  name: "complete_todo",
  config: {
    title: "Complete todo",
    description: "Marks a todo as done by id.",
    inputSchema: { id: z.string().min(1) },
    _meta: {
      "openai/outputTemplate": "ui://widget/todo.html",
      "openai/toolInvocation/invoking": "Completing todo",
      "openai/toolInvocation/invoked": "Completed todo",
    },
  },
  handler: withDedupe("complete_todo", async (args) => {
    console.log("complete_todo called", { args });
    const id = args?.id;
    if (!id) return createResponse("Missing todo id.");
    const todo = todoStore.complete(id);
    if (!todo) return createResponse(`Todo ${id} was not found.`);
    return createResponse(`Completed "${todo.title}".`);
  }),
};

// ============ Register All ============
export const registerAll = (server) => {
  // Register widget resource
  server.registerResource(
    todoWidgetResource.name,
    todoWidgetResource.uri,
    {},
    todoWidgetResource.handler
  );

  // Register tools
  const tools = [addTodoTool, completeTodoTool];
  tools.forEach(({ name, config, handler }) => {
    server.registerTool(name, config, handler);
  });
};
