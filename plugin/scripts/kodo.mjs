#!/usr/bin/env node
// The plugin's one entry point: finds this machine's Kodo and runs its
// kodo-mcp, either as the MCP server (no arguments) or as a hook
// (`hook <event>`, with the hook's JSON on stdin). The plugin ships no Kodo
// code of its own, so it always speaks the installed Kodo's version.
//
// Where Kodo is, first match wins:
// 1. KODO_MCP_SCRIPT: a path to kodo-mcp's script, for a custom setup.
// 2. mcp.json in Kodo's data folder, which Kodo writes each time it starts
//    (the desktop app or `pnpm start`).
// 3. This plugin inside a Kodo checkout: ../packages/mcp/dist/bin.js.
//
// The data folder matches packages/core/src/paths.ts; KODO_DATA_DIR overrides it.
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const hook = process.argv[2] === "hook";
const here = path.dirname(fileURLToPath(import.meta.url));

function dataDir(env = process.env) {
  if (env.KODO_DATA_DIR) return path.resolve(env.KODO_DATA_DIR);
  const home = os.homedir();
  if (process.platform === "win32") return path.join(env.APPDATA || path.join(home, "AppData", "Roaming"), "Kodo");
  if (process.platform === "darwin") return path.join(home, "Library", "Application Support", "Kodo");
  return path.join(env.XDG_DATA_HOME || path.join(home, ".local", "share"), "kodo");
}

function findKodo() {
  if (process.env.KODO_MCP_SCRIPT && fs.existsSync(process.env.KODO_MCP_SCRIPT)) return { command: process.execPath, args: [process.env.KODO_MCP_SCRIPT] };
  try {
    const saved = JSON.parse(fs.readFileSync(path.join(dataDir(), "mcp.json"), "utf8"));
    const script = saved?.args?.[0];
    if (typeof script === "string" && fs.existsSync(script)) {
      const command = typeof saved.command === "string" && fs.existsSync(saved.command) ? saved.command : process.execPath;
      return { command, args: [script] };
    }
  } catch {
    // Not recorded yet: Kodo hasn't started since it learned to record it.
  }
  const checkout = path.resolve(here, "../../packages/mcp/dist/bin.js");
  if (fs.existsSync(checkout)) return { command: process.execPath, args: [checkout] };
  return null;
}

const kodo = findKodo();
if (!kodo) {
  // A hook says nothing rather than break the session.
  if (hook) process.exit(0);
  process.stderr.write("Kodo: can't find Kodo on this machine. Start the Kodo app (or `pnpm start` in its folder) once, then restart this session. Or set KODO_MCP_SCRIPT to kodo-mcp's script.\n");
  process.exit(1);
}

// node:sqlite prints an ExperimentalWarning on some Node versions; keep stderr for real problems.
const flags = /^node(\.exe)?$/i.test(path.basename(kodo.command)) || kodo.command === process.execPath ? ["--no-warnings=ExperimentalWarning"] : [];
const child = spawn(kodo.command, [...flags, ...kodo.args, ...process.argv.slice(2)], { stdio: "inherit", windowsHide: true });
child.on("error", (err) => {
  process.stderr.write(`Kodo: couldn't start ${kodo.command}: ${err.message}\n`);
  process.exit(hook ? 0 : 1);
});
child.on("exit", (code, signal) => process.exit(hook ? 0 : (code ?? (signal ? 1 : 0))));
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => child.kill(sig));
