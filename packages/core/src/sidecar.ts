#!/usr/bin/env node
import { startApi } from "./api.js";
import { Kodo } from "./kodo.js";
import { dbFile } from "./paths.js";
import { auditDue, DEFAULT_AUDIT_SCHEDULE, type AuditSchedule } from "./schedule.js";
import type { AuditRun } from "./kodo.js";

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

let auditing = false;
async function weeklyAudits(): Promise<void> {
  if (auditing) return;
  auditing = true;
  try {
    const schedule = kodo.getSetting<AuditSchedule>("audit_schedule", DEFAULT_AUDIT_SCHEDULE);
    for (const p of kodo.listProjects()) {
      for (const r of kodo.repos(p.id)) {
        const last = kodo.getSetting<AuditRun | null>(`audit:${r.id}`, null);
        if (auditDue(last?.at ?? null, new Date(), schedule)) await kodo.runAudit(r.id);
      }
    }
    // Site health runs on the same weekly slot.
    for (const site of kodo.sitesDue((at) => auditDue(at, new Date(), schedule))) {
      await kodo.runSiteCheck(site.id).catch(() => undefined);
    }
  } catch (err) {
    process.stderr.write(`kodo: weekly audit stopped: ${err instanceof Error ? err.message : String(err)}\n`);
  } finally {
    auditing = false;
  }
}
const timer = setInterval(weeklyAudits, 60 * 60 * 1000);
setTimeout(weeklyAudits, 30_000).unref();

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
