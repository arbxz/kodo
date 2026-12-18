#!/usr/bin/env node
import { startApi } from "./api.js";
import { Kodo } from "./kodo.js";
import fs from "node:fs";
import path from "node:path";
import { dataDir, dbFile } from "./paths.js";
import { checkDue, DEFAULT_CHECK_SCHEDULE, type CheckSchedule } from "./schedule.js";

/**
 * The desktop app's core process. Tauri starts it, reads one JSON line from
 * stdout ({ url, token }) and talks to the loopback API from then on.
 * Changes Claude makes through the MCP server (another process, same
 * database) reach the board through watchExternal and /events.
 */
const kodo = new Kodo({ dbFile: dbFile() });
kodo.watchExternal();
const api = await startApi(kodo, {
  port: Number(process.env.KODO_PORT) || 0,
  origin: process.env.KODO_ORIGIN || undefined,
  webDir: process.env.KODO_WEB_DIR || undefined,
  token: process.env.KODO_TOKEN || undefined,
  // Where this install's MCP server is, so Settings can show the exact line to give Claude.
  mcp: process.env.KODO_MCP_SCRIPT ? { command: process.execPath, args: [process.env.KODO_MCP_SCRIPT] } : undefined,
});
process.stdout.write(`${JSON.stringify({ url: api.url, token: api.token })}\n`);
// Where this install's MCP server is, for the Claude Code plugin's launcher
// (plugin/scripts/kodo.mjs), which has no other way to find a Kodo that
// isn't on a fixed path. Only the command line; no token, no data.
if (process.env.KODO_MCP_SCRIPT) {
  try {
    fs.writeFileSync(path.join(dataDir(), "mcp.json"), `${JSON.stringify({ command: process.execPath, args: [process.env.KODO_MCP_SCRIPT] }, null, 2)}\n`);
  } catch (err) {
    process.stderr.write(`kodo: could not record the MCP server's path: ${err instanceof Error ? err.message : String(err)}\n`);
  }
}

let checking = false;
/**
 * The daily check, the same as "Run checks" on the dashboard: every repo is
 * fetched, its CI read and its dependencies audited, then every site gets a
 * Lighthouse run. Each repo and site runs once per daily slot, so a Mac that
 * was asleep at 09:00 catches up once when Kodo next runs.
 */
async function dailyChecks(): Promise<void> {
  if (checking) return;
  checking = true;
  try {
    const schedule = kodo.getSetting<CheckSchedule>("check_schedule", DEFAULT_CHECK_SCHEDULE);
    const due = (at: string | null) => checkDue(at, new Date(), schedule);
    for (const r of kodo.reposDue(due)) await kodo.checkRepo(r.id);
    for (const site of kodo.sitesDue(due)) await kodo.runSiteCheck(site.id).catch(() => undefined);
  } catch (err) {
    process.stderr.write(`kodo: daily check stopped: ${err instanceof Error ? err.message : String(err)}\n`);
  } finally {
    checking = false;
  }
}
const timer = setInterval(dailyChecks, 15 * 60 * 1000);
setTimeout(dailyChecks, 30_000).unref();

const stop = async () => {
  clearInterval(timer);
  await api.close();
  kodo.close();
  process.exit(0);
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
// The desktop app holds this process's stdin open and never writes to it.
// When the app ends, however it ends, the OS closes the pipe and the core stops with it.
if (process.env.KODO_EXIT_WITH_STDIN === "1") {
  process.stdin.on("end", stop);
  process.stdin.on("close", stop);
  process.stdin.resume();
}
