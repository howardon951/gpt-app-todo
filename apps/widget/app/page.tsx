"use client";

import { useEffect, useState } from "react";
import type {
  AddTodoInput,
  CompleteTodoInput,
  Todo,
  ToolOutput,
} from "../../../shared/types";

type ToolCallResult = {
  structuredContent?: ToolOutput;
};

type OpenAiGlobals = {
  toolOutput?: ToolOutput;
};

type OpenAiApi = {
  toolOutput?: ToolOutput;
  callTool?: (
    name: "add_todo" | "complete_todo",
    args: AddTodoInput | CompleteTodoInput
  ) => Promise<ToolCallResult>;
};

declare global {
  interface Window {
    openai?: OpenAiApi;
  }
}

const safeInitialTasks = (): Todo[] =>
  typeof window !== "undefined" ? window.openai?.toolOutput?.tasks ?? [] : [];

export default function Page() {
  const [tasks, setTasks] = useState<Todo[]>([]);

  useEffect(() => {
    setTasks(safeInitialTasks());

    const handleSetGlobals = (event: Event) => {
      const customEvent = event as CustomEvent<{ globals?: OpenAiGlobals }>;
      const globals = customEvent.detail?.globals;
      if (!globals?.toolOutput?.tasks) return;
      setTasks(globals.toolOutput.tasks);
    };

    window.addEventListener("openai:set_globals", handleSetGlobals, {
      passive: true,
    });

    return () => {
      window.removeEventListener("openai:set_globals", handleSetGlobals);
    };
  }, []);

  const mutateTasksLocally = (
    name: "add_todo" | "complete_todo" | "set_completed",
    payload: AddTodoInput | CompleteTodoInput | { id: string; completed: boolean }
  ) => {
    setTasks((prev) => {
      if (name === "add_todo") {
        const addPayload = payload as AddTodoInput;
        return [
          ...prev,
          {
            id: crypto.randomUUID(),
            title: addPayload.title,
            completed: false,
          },
        ];
      }

      if (name === "complete_todo") {
        const completePayload = payload as CompleteTodoInput;
        return prev.map((task) =>
          task.id === completePayload.id
            ? { ...task, completed: true }
            : task
        );
      }

      if (name === "set_completed") {
        const setPayload = payload as { id: string; completed: boolean };
        return prev.map((task) =>
          task.id === setPayload.id
            ? { ...task, completed: setPayload.completed }
            : task
        );
      }

      return prev;
    });
  };

  const callTodoTool = async (
    name: "add_todo" | "complete_todo",
    payload: AddTodoInput | CompleteTodoInput
  ) => {
    if (window.openai?.callTool) {
      const response = await window.openai.callTool(name, payload);
      if (response?.structuredContent?.tasks) {
        setTasks(response.structuredContent.tasks);
      }
      return;
    }

    mutateTasksLocally(name, payload);
  };

  const handleAdd = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const formData = new FormData(form);
    const title = String(formData.get("title") ?? "").trim();
    if (!title) return;
    await callTodoTool("add_todo", { title });
    form.reset();
  };

  const handleToggle = async (task: Todo, nextChecked: boolean) => {
    if (!nextChecked) {
      if (window.openai?.callTool) {
        return;
      }

      mutateTasksLocally("set_completed", { id: task.id, completed: false });
      return;
    }

    await callTodoTool("complete_todo", { id: task.id });
  };

  return (
    <main>
      <h2>Todo list</h2>
      <form id="add-form" autoComplete="off" onSubmit={handleAdd}>
        <input id="todo-input" name="title" placeholder="Add a task" />
        <button type="submit">Add</button>
      </form>
      <ul id="todo-list">
        {tasks.map((task) => (
          <li key={task.id} data-completed={String(Boolean(task.completed))}>
            <label>
              <input
                type="checkbox"
                checked={Boolean(task.completed)}
                onChange={(event) =>
                  handleToggle(task, event.currentTarget.checked)
                }
              />
              <span>{task.title}</span>
            </label>
          </li>
        ))}
      </ul>
    </main>
  );
}
