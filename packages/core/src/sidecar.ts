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
