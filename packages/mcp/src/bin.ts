#!/usr/bin/env node
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { logToStderr } from "@arbxz/repo-core";
import { Kodo, dbFile } from "@kodo/core";
import { createServer } from "./server.js";

/**
 * `kodo-mcp`: what an MCP client (Claude Desktop, Claude Code) starts over
 * stdio. It opens the same database file as the desktop app, so the board
 * shows Claude's changes as they happen. stdout belongs to the protocol;
 * anything for a person goes to stderr.
 */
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
