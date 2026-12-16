#!/usr/bin/env node
// Packs what the desktop app runs into apps/desktop/src-tauri/runtime/
// (generated, git-ignored; shipped as an app resource):
//
//   core/sidecar.mjs   the core: API, web UI server, scheduler (one file)
//   mcp/kodo-mcp.mjs   the MCP server Claude starts (one file)
//   web/               the built web UI the core serves
//
// The app runs both with the user's own Node (22.18 or newer), which Kodo's
// audits need anyway to drive npm, pnpm and yarn. Build the web UI first:
// `pnpm -r build`.
import { build } from "esbuild";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const out = path.join(root, "apps/desktop/src-tauri/runtime");
const web = path.join(root, "apps/web/dist");

try {
  await fs.access(path.join(web, "index.html"));
} catch {
  console.error("apps/web/dist is missing. Run pnpm -r build first.");
  process.exit(1);
}

await fs.rm(out, { recursive: true, force: true });
const common = {
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node22",
  // CommonJS dependencies call require(); ESM has none, so give them one.
  banner: { js: 'import { createRequire as __kodoRequire } from "node:module"; globalThis.require ??= __kodoRequire(import.meta.url);' },
  legalComments: "linked",
  logLevel: "warning",
};
await build({ ...common, entryPoints: [path.join(root, "packages/core/src/sidecar.ts")], outfile: path.join(out, "core/sidecar.mjs") });
await build({ ...common, entryPoints: [path.join(root, "packages/mcp/src/bin.ts")], outfile: path.join(out, "mcp/kodo-mcp.mjs") });
await fs.cp(web, path.join(out, "web"), { recursive: true });
const pkg = JSON.parse(await fs.readFile(path.join(root, "package.json"), "utf8"));
console.log(`bundled kodo ${pkg.version} into ${path.relative(root, out)}`);
