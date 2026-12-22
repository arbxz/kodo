import { randomUUID } from "node:crypto";
import { tx, type Db } from "./db.js";
import { sanitizeText } from "./sanitize.js";

/**
 * Which AI clients are connected over MCP and what they are calling, for the
 * person at the app. The MCP server runs in the client's process, so it
 * writes here and the desktop sidecar reads: a session per connection, kept
 * alive by a heartbeat, and a row per tool call.
 *
 * A call keeps the tool, a short label of what it was about (a ticket key, a
 * title, a project) and how it ended. Bodies, notes and results are not kept.
 * This stays in Kodo's own database and is left out of exports.
 */

/** How often a connected server says it is still there. */
export const HEARTBEAT_MS = 30_000;
/** With no heartbeat for this long, the client is gone (killed, or the machine slept). */
export const STALE_MS = 90_000;
const KEEP_CALLS = 500;
const KEEP_SESSIONS = 100;

/** The names clients give themselves, as the person knows them. */
const CLIENT_NAMES: Record<string, string> = { "claude-code": "Claude Code", "claude-ai": "Claude Desktop" };

export interface McpClient { name?: string; title?: string; version?: string }
export interface McpCallStart {
  tool: string;
  title: string;
  target: string | null;
  /** The tool stores results without an activity row (an audit, a Lighthouse run), so the board must refresh after it. */
  quietWrite?: boolean;
}
export type McpCallState = "running" | "done" | "failed" | "interrupted";
export interface McpSession { id: string; client: string; version: string | null; started_at: string; calls: number; last_call_at: string | null }
export interface McpCall { id: number; client: string; tool: string; title: string; target: string | null; at: string; duration_ms: number | null; state: McpCallState; error: string | null }
export interface McpStatus {
  /** Clients connected now, longest-connected first. */
  sessions: McpSession[];
  /** With nobody connected, the client seen last. */
  last: { client: string; seen_at: string } | null;
  /** Newest first. */
  calls: McpCall[];
}

type Row = Record<string, unknown>;

function clip(value: unknown, max: number): string {
  // Labels come from the client: one line, no control characters, no emails or handles.
  // oxlint-disable-next-line no-control-regex
  const text = sanitizeText(String(value ?? "").replace(/[\u0000-\u001f\u007f]+/g, " ")).replace(/\s+/g, " ");
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

export class McpLog {
  private readonly heartbeats = new Map<string, NodeJS.Timeout>();

  constructor(private readonly db: Db, private readonly now: () => Date) {}

  private stamp(): string {
    return this.now().toISOString();
  }

  private staleBefore(): string {
    return new Date(this.now().getTime() - STALE_MS).toISOString();
  }

  // ---------- written by the MCP server ----------

  /** A client connected. It counts as connected until end(), or until its heartbeat stops. */
  start(client: McpClient, heartbeatMs = HEARTBEAT_MS): string {
    const id = randomUUID();
    const at = this.stamp();
    const name = clip(client.title || CLIENT_NAMES[client.name ?? ""] || client.name, 60) || "An AI client";
    tx(this.db, () => {
      this.db
        .prepare("INSERT INTO mcp_session (id, client, version, started_at, seen_at) VALUES (?, ?, ?, ?, ?)")
        .run(id, name, clip(client.version, 40) || null, at, at);
      this.db
        .prepare("DELETE FROM mcp_session WHERE seen_at < ? AND id NOT IN (SELECT session_id FROM mcp_call) AND id NOT IN (SELECT id FROM mcp_session ORDER BY seen_at DESC LIMIT ?)")
        .run(this.staleBefore(), KEEP_SESSIONS);
    });
    const timer = setInterval(() => {
      try {
        this.db.prepare("UPDATE mcp_session SET seen_at = ? WHERE id = ?").run(this.stamp(), id);
      } catch {
        // A busy database costs one heartbeat; the next one catches up.
      }
    }, heartbeatMs);
    timer.unref();
    this.heartbeats.set(id, timer);
    return id;
  }

  end(id: string): void {
    clearInterval(this.heartbeats.get(id));
    if (!this.heartbeats.delete(id) || !this.db.isOpen) return;
    const at = this.stamp();
    this.db.prepare("UPDATE mcp_session SET seen_at = ?, ended_at = ? WHERE id = ?").run(at, at, id);
  }

  /** End the sessions this process started, before its database closes. */
  endAll(): void {
    for (const id of this.heartbeats.keys()) {
      try {
        this.end(id);
      } catch {
        // The heartbeat has stopped, so it goes stale instead.
      }
    }
  }

  begin(session: string, call: McpCallStart): number {
    const at = this.stamp();
    return tx(this.db, () => {
      const res = this.db
        .prepare("INSERT INTO mcp_call (session_id, tool, title, target, quiet_write, at) VALUES (?, ?, ?, ?, ?, ?)")
        .run(session, clip(call.tool, 80), clip(call.title, 80), (call.target && clip(call.target, 120)) || null, call.quietWrite ? 1 : 0, at);
      this.db.prepare("UPDATE mcp_session SET calls = calls + 1, last_call_at = ?, seen_at = ? WHERE id = ?").run(at, at, session);
      const id = Number(res.lastInsertRowid);
      this.db.prepare("DELETE FROM mcp_call WHERE id <= ?").run(id - KEEP_CALLS);
      return id;
    });
  }

  /** The call ended; error is Kodo's error code, or null when it worked. */
  finish(id: number, error: string | null, durationMs: number): void {
    this.db.prepare("UPDATE mcp_call SET finished_at = ?, duration_ms = ?, error = ? WHERE id = ?").run(this.stamp(), Math.round(durationMs), error, id);
  }

  // ---------- read by the app ----------

  private live(): Row[] {
    return this.db.prepare("SELECT * FROM mcp_session WHERE ended_at IS NULL AND seen_at >= ? ORDER BY started_at, id").all(this.staleBefore()) as Row[];
  }

  status(limit = 50): McpStatus {
    const live = this.live();
    const ids = new Set(live.map((s) => s.id));
    const last = live.length ? undefined : (this.db.prepare("SELECT client, seen_at FROM mcp_session ORDER BY seen_at DESC LIMIT 1").get() as Row | undefined);
    const n = Number.isFinite(limit) ? Math.min(Math.max(1, Math.trunc(limit)), 200) : 50;
    const calls = this.db
      .prepare("SELECT c.*, s.client FROM mcp_call c JOIN mcp_session s ON s.id = c.session_id ORDER BY c.id DESC LIMIT ?")
      .all(n) as Row[];
    return {
      sessions: live.map((s) => ({
        id: String(s.id), client: String(s.client), version: s.version as string | null, started_at: String(s.started_at),
        calls: Number(s.calls), last_call_at: s.last_call_at as string | null,
      })),
      last: last ? { client: String(last.client), seen_at: String(last.seen_at) } : null,
      calls: calls.map((c) => ({
        id: Number(c.id), client: String(c.client), tool: String(c.tool), title: String(c.title), target: c.target as string | null,
        at: String(c.at), duration_ms: c.duration_ms as number | null, error: c.error as string | null,
        state: c.finished_at ? (c.error ? "failed" : "done") : ids.has(c.session_id) ? "running" : "interrupted",
      })),
    };
  }

  /**
   * For Kodo.watchExternal: each poll says what moved here since the last.
   * `wrote`: another process wrote to this log, a heartbeat included.
   * `changed`: something the app shows is different.
   * `refresh`: a call that stores results without an activity row finished.
   */
  watcher(): () => { wrote: boolean; changed: boolean; refresh: boolean } {
    let seenCall = Number((this.db.prepare("SELECT coalesce(max(id), 0) AS m FROM mcp_call").get() as { m: number }).m);
    const running = new Set((this.db.prepare("SELECT id FROM mcp_call WHERE finished_at IS NULL").all() as Row[]).map((r) => Number(r.id)));
    const newer = this.db.prepare("SELECT id, finished_at, quiet_write FROM mcp_call WHERE id > ? ORDER BY id");
    const one = this.db.prepare("SELECT id, finished_at, quiet_write FROM mcp_call WHERE id = ?");
    const beat = this.db.prepare("SELECT max(seen_at) AS seen, count(ended_at) AS ended, count(*) AS n FROM mcp_session");
    const beats = () => Object.values(beat.get() as Row).join("|");
    const connected = () => this.live().map((s) => s.id).join("|");
    let lastBeats = beats();
    let lastConnected = connected();
    return () => {
      let calls = false;
      let refresh = false;
      const settle = (r: Row) => {
        calls = true;
        refresh ||= r.quiet_write === 1;
      };
      for (const id of running) {
        const r = one.get(id) as Row | undefined;
        if (r && !r.finished_at) continue;
        running.delete(id);
        if (r) settle(r);
      }
      for (const r of newer.all(seenCall) as Row[]) {
        seenCall = Number(r.id);
        calls = true;
        if (r.finished_at) settle(r);
        else running.add(seenCall);
      }
      const b = beats();
      const c = connected();
      const out = { wrote: calls || b !== lastBeats, changed: calls || c !== lastConnected, refresh };
      lastBeats = b;
      lastConnected = c;
      return out;
    };
  }
}
