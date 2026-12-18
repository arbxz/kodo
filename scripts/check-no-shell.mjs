#!/usr/bin/env node
// ACCEPTANCE §8: child processes are spawned with argument arrays and never
// through a shell. Fails on any source file that imports child_process's
// shell-taking functions (exec, execSync) or passes `shell: true`.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const dirs = ["packages/repo-core/src", "packages/core/src", "packages/mcp/src", "apps/web/src", "scripts", "plugin/scripts"];
const bad = [];
const IMPORT = /import\s*\{([^}]*)\}\s*from\s*["'](?:node:)?child_process["']/g;

function walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p);
    else if (/\.(ts|tsx|mjs|js)$/.test(e.name) && !p.endsWith("check-no-shell.mjs")) {
      const text = fs.readFileSync(p, "utf8");
      for (const m of text.matchAll(IMPORT)) {
        const names = m[1].split(",").map((n) => n.trim().split(/\s+as\s+/)[0]);
        for (const n of names) if (n === "exec" || n === "execSync") bad.push(`${path.relative(root, p)}: imports ${n} from child_process (use execFile or spawn with an argument array)`);
      }
      if (/\bshell\s*:\s*true\b/.test(text)) bad.push(`${path.relative(root, p)}: passes shell: true`);
    }
  }
}
for (const d of dirs) walk(path.join(root, d));
if (bad.length) {
  console.error(bad.join("\n"));
  process.exit(1);
}
console.log("check-no-shell: no shell-spawned child processes");
