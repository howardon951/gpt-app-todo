import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";

const rootDir = path.dirname(fileURLToPath(import.meta.url));

const run = (command, args, options = {}) =>
  spawn(command, args, {
    stdio: "inherit",
    shell: process.platform === "win32",
    ...options,
  });

const server = run("node", ["--watch", "apps/server/server.js"], {
  cwd: path.resolve(rootDir, ".."),
});

const widget = run("pnpm", ["--dir", "apps/widget", "dev"], {
  cwd: path.resolve(rootDir, ".."),
});

const shutdown = (signal) => {
  if (server.pid) server.kill(signal);
  if (widget.pid) widget.kill(signal);
};

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
