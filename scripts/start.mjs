#!/usr/bin/env node
// `pnpm start`: run Kodo in the browser. Starts the core on 127.0.0.1:7420
// (KODO_PORT to change it), serving the built web UI and the API together,
// and prints the address. Build first with `pnpm build`. The database is the
// same one Claude's MCP server uses (KODO_DATA_DIR overrides where it lives),
// so Claude's changes show up on the page as they happen.

import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const web = path.join(root, "apps/web/dist");
const sidecar = path.join(root, "packages/core/dist/sidecar.js");
const mcp = path.join(root, "packages/mcp/dist/bin.js");
for (const f of [sidecar, path.join(web, "index.html"), mcp]) {
  if (!fs.existsSync(f)) {
    console.error(`Missing ${path.relative(root, f)}. Run pnpm build first.`);
    process.exit(1);
  }
}

const port = process.env.KODO_PORT || "7420";
const child = spawn(process.execPath, ["--no-warnings=ExperimentalWarning", sidecar], {
  env: { ...process.env, KODO_PORT: port, KODO_WEB_DIR: web, KODO_MCP_SCRIPT: mcp },
  stdio: ["ignore", "pipe", "inherit"],
});
createInterface({ input: child.stdout }).once("line", (line) => {
  const { url } = JSON.parse(line);
  console.log(`
  Kodo is running at ${url}
  Stop it with Ctrl+C.

  Connect Claude (same database, changes appear live):
    Claude Code:     claude mcp add kodo -- node ${mcp}
    Claude Desktop:  add to claude_desktop_config.json →
      "mcpServers": { "kodo": { "command": "node", "args": [${JSON.stringify(mcp)}] } }
`);
  if (process.argv.includes("--open")) {
    const opener = process.platform === "darwin" ? "open" : process.platform === "win32" ? "start" : "xdg-open";
    spawn(opener, [url], { stdio: "ignore", shell: process.platform === "win32", detached: true }).unref();
  }
});
child.on("exit", (code) => process.exit(code ?? 0));
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => child.kill(sig));
