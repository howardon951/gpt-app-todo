import { AsyncLocalStorage } from "node:async_hooks";
import { createHash } from "node:crypto";

// ============ Request Context ============
const requestContext = new AsyncLocalStorage();

export const getSessionId = () =>
  requestContext.getStore()?.sessionId ?? "no-session";

export const runWithSession = (sessionId, fn) =>
  requestContext.run({ sessionId }, fn);

// ============ Todo Store ============
let todos = [];
let nextId = 1;

export const todoStore = {
  getAll: () => todos,

  add: (title) => {
    const todo = { id: `todo-${nextId++}`, title, completed: false };
    todos = [...todos, todo];
    console.log("Store: Todo added", { todo, count: todos.length });
    return todo;
  },

  findById: (id) => todos.find((t) => t.id === id),

  complete: (id) => {
    const todo = todos.find((t) => t.id === id);
    if (!todo) return null;
    todos = todos.map((t) => (t.id === id ? { ...t, completed: true } : t));
    console.log("Todo completed", { id, count: todos.length });
    return todo;
  },
};

// ============ Response Helper ============
export const createResponse = (message) => ({
  content: message ? [{ type: "text", text: message }] : [],
  structuredContent: { tasks: todoStore.getAll() },
});

// ============ Dedupe Middleware ============
const DEDUPE_TTL_MS = 3000;
const recentCalls = new Map();

const makeKey = (toolName, args) => {
  const payload = JSON.stringify(args ?? {});
  const hash = createHash("sha256")
    .update(`${toolName}|${getSessionId()}|${payload}`)
    .digest("hex");
  return `${toolName}:${hash}`;
};

export const withDedupe = (toolName, handler) => async (args) => {
  const key = makeKey(toolName, args);
  const cached = recentCalls.get(key);

  if (cached && cached.expiresAt > Date.now()) {
    console.log(`${toolName} deduped`);
    return cached.result;
  }

  const result = await handler(args);
  recentCalls.set(key, { result, expiresAt: Date.now() + DEDUPE_TTL_MS });
  return result;
};

