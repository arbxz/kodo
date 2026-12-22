import assert from "node:assert/strict";
import path from "node:path";
import { after, describe, it } from "node:test";
import { Kodo } from "../src/kodo.js";
import { STALE_MS } from "../src/mcp-log.js";
import { cleanup, kodo, tempDir } from "./helpers/fixtures.js";

after(cleanup);

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe("the MCP connection log", () => {
  it("shows a client from when it connects until it leaves, then as last seen", () => {
    const { k } = kodo();
    assert.deepEqual(k.mcp.status(), { sessions: [], last: null, calls: [] });
    const id = k.mcp.start({ name: "claude-code", version: "2.1.0" });
    const [s] = k.mcp.status().sessions;
    assert.equal(s.client, "Claude Code");
    assert.equal(s.version, "2.1.0");
    assert.equal(s.calls, 0);
    k.mcp.end(id);
    assert.equal(k.mcp.status().sessions.length, 0);
    assert.equal(k.mcp.status().last?.client, "Claude Code");
    k.close();
  });

  it("drops a client whose heartbeat stopped, and calls its unfinished call interrupted", () => {
    let now = new Date("2026-12-22T10:00:00Z");
    const { k } = kodo({ now: () => now });
    const id = k.mcp.start({ name: "other-client" });
    k.mcp.begin(id, { tool: "run_audit", title: "Run a dependency audit", target: "Demo" });
    assert.equal(k.mcp.status().calls[0].state, "running");
    now = new Date(now.getTime() + STALE_MS + 1);
    const s = k.mcp.status();
    assert.equal(s.sessions.length, 0);
    assert.equal(s.last?.client, "other-client");
    assert.equal(s.calls[0].state, "interrupted");
    k.close();
  });

  it("records how a call ended, newest first, and keeps the last 500", () => {
    const { k } = kodo();
    const id = k.mcp.start({ name: "claude-ai" });
    k.mcp.finish(k.mcp.begin(id, { tool: "search", title: "Search", target: "x" }), null, 3.4);
    k.mcp.finish(k.mcp.begin(id, { tool: "get_ticket", title: "Get a ticket", target: "NOPE-1" }), "not_found", 1);
    const { calls, sessions } = k.mcp.status();
    assert.deepEqual(calls.map((c) => [c.tool, c.state, c.error, c.duration_ms, c.client]), [["get_ticket", "failed", "not_found", 1, "Claude Desktop"], ["search", "done", null, 3, "Claude Desktop"]]);
    assert.equal(sessions[0].calls, 2);
    for (let i = 0; i < 510; i++) k.mcp.begin(id, { tool: "search", title: "Search", target: null });
    assert.equal((k.db.prepare("SELECT count(*) AS n FROM mcp_call").get() as { n: number }).n, 500);
    k.close();
  });

  it("cleans what a client calls itself and what its calls are about", () => {
    const { k } = kodo();
    const id = k.mcp.start({ name: `evil\n${"x".repeat(200)}` });
    k.mcp.begin(id, { tool: "create_ticket", title: "Create a ticket", target: "Ask ada.secret@example.com\nor @octo-dana" });
    const s = k.mcp.status();
    assert.ok(s.sessions[0].client.length <= 60 && !s.sessions[0].client.includes("\n"));
    assert.equal(s.calls[0].target, "Ask [email] or @[user]");
    k.close();
  });

  it("stays out of exports", () => {
    const { k } = kodo();
    k.mcp.start({ name: "claude-code" });
    assert.doesNotMatch(JSON.stringify(k.exportData()), /Claude Code|mcp_/);
    k.close();
  });
});

describe("watching the log from the app's process", () => {
  it("announces connections and calls as mcp, a stored audit as external, and heartbeats not at all", async () => {
    const dbFile = path.join(tempDir(), "kodo.db");
    const app = new Kodo({ dbFile });
    const server = new Kodo({ dbFile });
    let seen: string[] = [];
    app.events.on("change", (e) => seen.push(e.entity));
    app.watchExternal(15);
    const next = async () => {
      await wait(90);
      const out = [...new Set(seen)];
      seen = [];
      return out;
    };
    try {
      const id = server.mcp.start({ name: "claude-code" }, 10);
      assert.deepEqual(await next(), ["mcp"]);
      assert.deepEqual(await next(), [], "heartbeats alone are silent");
      const read = server.mcp.begin(id, { tool: "search", title: "Search", target: "x" });
      assert.deepEqual(await next(), ["mcp"]);
      server.mcp.finish(read, null, 1);
      assert.deepEqual(await next(), ["mcp"], "a read must not claim a record changed");
      const audit = server.mcp.begin(id, { tool: "run_audit", title: "Run a dependency audit", target: "Demo", quietWrite: true });
      await next();
      server.setSetting("audit-like", 1);
      server.mcp.finish(audit, null, 1);
      assert.deepEqual((await next()).sort(), ["external", "mcp"]);
      server.mcp.end(id);
      assert.deepEqual(await next(), ["mcp"]);
      server.setSetting("other", 1);
      assert.deepEqual(await next(), ["external"]);
    } finally {
      server.close();
      app.close();
    }
  });
});
