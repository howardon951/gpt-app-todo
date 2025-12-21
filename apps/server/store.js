// @ts-check
import { createHash } from "node:crypto";

/** @typedef {import("../../shared/types").Todo} Todo */
/** @typedef {import("../../shared/types").ToolOutput} ToolOutput */

// ============ Todo Store ============
/** @type {Todo[]} */
let todos = [];
let nextId = 1;

export const todoStore = {
  getAll: () => todos,

  add: (title) => {
    const todo = { id: `todo-${nextId++}`, title, completed: false };
    todos = [...todos, todo];
    console.log(`Todo added: "${title}" (total: ${todos.length})`);
    return todo;
  },

  findById: (id) => todos.find((t) => t.id === id),

  complete: (id) => {
    const todo = todos.find((t) => t.id === id);
    if (!todo) return null;
    todos = todos.map((t) => (t.id === id ? { ...t, completed: true } : t));
    console.log(`Todo completed: "${todo.title}"`);
    return todo;
  },
};

// ============ Tool Result Helper ============
export const createToolResult = (message) => {
  /** @type {ToolOutput} */
  const structuredContent = { tasks: todoStore.getAll() };
  return {
    content: message ? [{ type: "text", text: message }] : [],
    structuredContent,
  };
};

// ============ Dedupe Middleware ============
const DEDUPE_TTL_MS = 3000;
const recentCalls = new Map();

const makeDedupeKey = (toolName, args) => {
  const payload = JSON.stringify(args ?? {});
  const hash = createHash("sha256")
    .update(`${toolName}|${payload}`)
    .digest("hex");
  return `${toolName}:${hash}`;
};

export const withDedupe = (toolName, handler) => async (args) => {
  const key = makeDedupeKey(toolName, args);
  const cached = recentCalls.get(key);

  if (cached && cached.expiresAt > Date.now()) {
    console.log(`${toolName} deduped (cached result returned)`);
    return cached.result;
  }

  const result = await handler(args);
  recentCalls.set(key, { result, expiresAt: Date.now() + DEDUPE_TTL_MS });
  return result;
};
