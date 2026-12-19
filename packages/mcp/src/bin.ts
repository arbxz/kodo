#!/usr/bin/env node
import fs from "node:fs";

/**
 * `kodo-mcp`: what an MCP client (Claude Desktop, Claude Code) starts over
 * stdio. It opens the same database file as the desktop app, so the board
 * shows Claude's changes as they happen. stdout belongs to the protocol;
 * anything for a person goes to stderr.
 *
 * `kodo-mcp hook <event>` runs one of the Claude Code plugin's hooks instead
 * (see hook.ts). It loads only what the hook needs, so edits stay fast.
 *
 * `kodo-mcp export > kodo.json` and `kodo-mcp import kodo.json [--dry-run]
 * [--from <old folder> --to <new folder>]` move Kodo's data between installs,
 * the same as Settings → Move your data in the app.
 */
if (process.argv[2] === "export" || process.argv[2] === "import") {
  const { runTransfer } = await import("./transfer-cli.js");
  process.exitCode = await runTransfer(process.argv.slice(2));
} else if (process.argv[2] === "hook") {
  const { runHook } = await import("./hook.js");
  await runHook(process.argv[3] ?? "", async () => {
    const { Kodo, dbFile } = await import("@kodo/core");
    // Never create a database just to answer a hook: no Kodo yet means nothing to say.
    if (!fs.existsSync(dbFile())) return null;
    return new Kodo({ dbFile: dbFile() });
  });
} else {
  const { StdioServerTransport } = await import("@modelcontextprotocol/sdk/server/stdio.js");
  const { logToStderr } = await import("@kodo/repo-core");
  const { Kodo, dbFile } = await import("@kodo/core");
  const { createServer } = await import("./server.js");
  logToStderr();
  const kodo = new Kodo({ dbFile: dbFile() });
  const server = createServer(kodo);
  const close = () => {
    kodo.close();
    process.exit(0);
  };
  process.on("SIGINT", close);
  process.on("SIGTERM", close);
  process.stdin.on("close", close);
  await server.connect(new StdioServerTransport());
}
