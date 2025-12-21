export type Todo = {
  id: string;
  title: string;
  completed: boolean;
};

export type ToolOutput = {
  tasks: Todo[];
};

export type AddTodoInput = {
  title: string;
};

export type CompleteTodoInput = {
  id: string;
};

export type WidgetState = {
  tasks: Todo[];
};
