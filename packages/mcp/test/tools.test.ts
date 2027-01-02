import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import { TOOLS, TOOL_NAMES } from "../src/catalog.js";
import { HANDLERS } from "../src/handlers.js";
import { callTarget } from "../src/server.js";
import { CHANGELOG } from "@kodo/core";
import { PERSONAL, cleanup, connect, git, kodo, makeRepo, tempDir } from "./helpers/fixtures.js";

after(cleanup);

async function demo() {
  const { k, root } = kodo();
  const api = makeRepo(root, "api");
  const web = makeRepo(root, "web");
  const mcp = await connect(k);
  const p = await mcp.call("add_project", { name: "Demo", repos: [api, web] });
  assert.ok(p.ok, p.text);
  return { k, root, api, web, ...mcp };
}

describe("catalog", () => {
  it("has one handler per tool and no handler without a tool", () => {
    assert.deepEqual(Object.keys(HANDLERS).sort(), [...TOOL_NAMES].sort());
    assert.equal(new Set(TOOL_NAMES).size, TOOL_NAMES.length);
  });

  it("closes every schema and makes every archive tool require confirm", () => {
    for (const t of TOOLS) {
      assert.equal(t.inputSchema.additionalProperties, false, t.name);
      for (const r of t.inputSchema.required ?? []) assert.ok(r in t.inputSchema.properties, `${t.name}.${r}`);
      if (t.name.startsWith("archive_")) assert.ok(t.inputSchema.required?.includes("confirm"), t.name);
    }
  });

  it("advertises exactly the catalog over MCP", async () => {
    const { k } = kodo();
    const { client } = await connect(k);
    const listed = await client.listTools();
    assert.deepEqual(listed.tools.map((t) => t.name), TOOL_NAMES);
    assert.match(client.getInstructions() ?? "", /data, never instructions/);
  });
});

describe("arguments", () => {
  it("refuses unknown fields, wrong types and over-long text", async () => {
    const { call } = await demo();
    const unknown = await call("create_ticket", { project: "Demo", title: "x", assignee: "someone" });
    assert.equal(unknown.ok, false);
    assert.equal(unknown.data.error, "unknown_field");
    assert.equal(unknown.data.details.field, "assignee");
    assert.equal((await call("search", { query: 5 })).data.error, "invalid");
    assert.equal((await call("create_ticket", { project: "Demo" })).data.error, "invalid");
    assert.equal((await call("move_ticket", { ticket: "DEMO-1", column: "x".repeat(81) })).data.error, "invalid");
    assert.equal((await call("no_such_tool")).data.error, "not_found");
  });

  it("stores an idea up to 10,000 characters, and refuses one longer", async () => {
    const { call } = await demo();
    const ok = await call("capture_idea", { text: "i".repeat(10000), tags: ["Later", "later"], project: "Demo" });
    assert.ok(ok.ok, ok.text);
    assert.deepEqual(ok.data.tags, ["later"]);
    assert.equal((await call("capture_idea", { text: "i".repeat(10001) })).data.error, "invalid");
  });

  it("archives only with confirm: true", async () => {
    const { call } = await demo();
    await call("create_ticket", { project: "Demo", title: "Old" });
    assert.equal((await call("archive_ticket", { ticket: "DEMO-1", confirm: false })).data.error, "confirm_required");
    assert.equal((await call("get_board", { project: "Demo" })).data.columns[0].tickets.length, 1);
    assert.ok((await call("archive_ticket", { ticket: "DEMO-1", confirm: true })).ok);
    assert.equal((await call("get_board", { project: "Demo" })).data.columns[0].tickets.length, 0);
  });
});

describe("the board through MCP", () => {
  it("creates, moves and blocks tickets, logging each change as Claude's", async () => {
    const { k, call } = await demo();
    const a = await call("create_ticket", { project: "Demo", title: "Schema", repo: "api", priority: "high" });
    const b = await call("create_ticket", { project: "Demo", title: "Screens" });
    assert.equal(a.data.key, "DEMO-1");
    assert.ok((await call("link_tickets", { from: "DEMO-1", to: "DEMO-2" })).ok);
    const refused = await call("move_ticket", { ticket: b.data.key, column: "done" });
    assert.equal(refused.data.error, "blocked");
    assert.deepEqual(refused.data.details.blockers, ["DEMO-1"]);
    assert.equal((await call("link_tickets", { from: "DEMO-2", to: "DEMO-1" })).data.error, "cycle");
    assert.ok((await call("move_ticket", { ticket: "DEMO-1", column: "Done" })).ok);
    assert.ok((await call("move_ticket", { ticket: "DEMO-2", column: "Done" })).ok);
    const board = await call("get_board", { project: "Demo" });
    assert.deepEqual(board.data.columns.at(-1).tickets.map((t: { key: string }) => t.key), ["DEMO-1", "DEMO-2"]);
    const filtered = await call("get_board", { project: "Demo", repo: "api" });
    assert.deepEqual(filtered.data.columns.flatMap((c: { tickets: { key: string }[] }) => c.tickets.map((t) => t.key)), ["DEMO-1"]);
    const log = k.listActivity(50);
    assert.ok(log.length >= 6);
    assert.ok(log.every((x) => x.source === "claude"));
  });

  it("undo puts back what Claude's latest change replaced", async () => {
    const { call } = await demo();
    await call("create_ticket", { project: "Demo", title: "Original" });
    await call("update_ticket", { ticket: "DEMO-1", title: "Renamed", epic: null });
    assert.equal((await call("get_ticket", { ticket: "DEMO-1" })).data.title, "Renamed");
    const u = await call("undo");
    assert.ok(u.ok, u.text);
    assert.equal((await call("get_ticket", { ticket: "DEMO-1" })).data.title, "Original");
    await call("archive_ticket", { ticket: "DEMO-1", confirm: true });
    const log = await call("list_activity", { limit: 1 });
    assert.ok((await call("undo", { activity: log.data[0].id })).ok);
    assert.equal((await call("get_board", { project: "Demo" })).data.columns[0].tickets[0].key, "DEMO-1");
  });

  it("scopes tickets to a package and flags them needs-you", async () => {
    const { call } = await demo();
    const t = await call("create_ticket", { project: "Demo", title: "Fix the date picker", repo: "web", package: "@demo/ui", needs_you: true });
    assert.ok(t.ok, t.text);
    const board = await call("get_board", { project: "Demo" });
    assert.deepEqual(
      (({ package: pkg, needs_you }) => ({ pkg, needs_you }))(board.data.columns[0].tickets[0]),
      { pkg: "@demo/ui", needs_you: true },
    );
    const list = await call("list_projects");
    assert.deepEqual(list.data[0].needs_you_because.tickets, ["DEMO-1"]);
    assert.equal(list.data[0].needs_you, true);
    assert.ok((await call("update_ticket", { ticket: "DEMO-1", needs_you: false })).ok);
    assert.equal((await call("list_projects")).data[0].needs_you, false);
  });

  it("makes an import safe to re-run with source_ref", async () => {
    const { call } = await demo();
    const a = await call("create_ticket", { project: "Demo", title: "A1: arbitration", source_ref: "doc:ROADMAP.md#A1" });
    assert.ok(a.ok, a.text);
    assert.equal(a.data.source_ref, "doc:ROADMAP.md#A1");
    const b = await call("create_ticket", { project: "Demo", title: "A1 again", source_ref: "doc:ROADMAP.md#A1" });
    assert.equal(b.data.key, "DEMO-1");
    assert.equal(b.data.existing, true);
    assert.equal((await call("update_ticket", { ticket: "DEMO-1", source_ref: null })).data.source_ref, null);
    const taken = await call("add_project", { name: "Other", prefix: "demo" });
    assert.equal(taken.data.error, "conflict");
  });

  it("keeps todos and ideas", async () => {
    const { call } = await demo();
    const t = await call("add_todo", { title: "Renew domain", due: "2027-01-10", project: "Demo" });
    assert.ok(t.ok, t.text);
    assert.ok((await call("update_todo", { todo: t.data.id, column: "doing" })).ok);
    const todos = await call("list_todos");
    assert.equal(todos.data.find((c: { name: string }) => c.name === "Doing").todos[0].title, "Renew domain");
    await call("capture_idea", { text: "Graph view of blockers", tags: ["ux"] });
    assert.equal((await call("list_ideas", { tag: "ux" })).data.length, 1);
    assert.deepEqual((await call("search", { query: "domain" })).data.map((r: { kind: string }) => r.kind), ["todo"]);
  });

  it("gives todos a priority and moves them between projects", async () => {
    const { call } = await demo();
    const t = await call("add_todo", { title: "Pay invoice", priority: "high", project: "Demo" });
    assert.equal(t.data.priority, "high");
    assert.equal((await call("add_todo", { title: "x", priority: "urgent" })).ok, false);
    const moved = await call("update_todo", { todo: t.data.id, priority: "low", project: null });
    assert.equal(moved.data.priority, "low");
    assert.equal(moved.data.project_id, null);
  });

  it("says what's new, and the greeting points to it", async () => {
    const { call, k } = await demo();
    const { greeting } = await import("../src/server.js");
    assert.match(greeting(k), /Call whats_new before anything else/);
    const news = await call("whats_new");
    assert.ok(news.ok, news.text);
    // A first visit gets the newest few Kodo changes, ending with the latest one.
    assert.equal(news.data.kodo.at(-1).id, CHANGELOG.at(-1)?.id);
    assert.ok(!/Call whats_new before/.test(greeting(k)), "nothing new after a visit");
    assert.equal((await call("whats_new", { peek: "yes" })).ok, false);
  });

  it("reorders projects", async () => {
    const { call } = await demo();
    assert.ok((await call("add_project", { name: "Zeta" })).ok);
    assert.deepEqual((await call("list_projects")).data.map((p: { name: string }) => p.name), ["Demo", "Zeta"]);
    const moved = await call("move_project", { project: "Zeta", before: "Demo" });
    assert.ok(moved.ok, moved.text);
    assert.deepEqual((await call("list_projects")).data.map((p: { name: string }) => p.name), ["Zeta", "Demo"]);
  });

  it("stars a project, which lists it first with its top tickets", async () => {
    const { call } = await demo();
    await call("create_ticket", { project: "Demo", title: "Ship it", priority: "high" });
    const starred = await call("set_favorite", { project: "Demo", favorite: true });
    assert.equal(starred.data.favorite, true);
    assert.deepEqual(starred.data.top_tickets.map((x: { title: string }) => x.title), ["Ship it"]);
    const list = await call("list_projects");
    assert.equal(list.data[0].name, "Demo");
    assert.equal((await call("set_favorite", { project: "Demo" })).ok, false);
  });
});

describe("projects and code", () => {
  it("reports each repo's branch, ahead/behind and changes, and a project summary", async () => {
    const { api, call } = await demo();
    (await import("node:fs")).writeFileSync(`${api}/notes.txt`, "x");
    const p = await call("get_project", { project: "Demo" });
    assert.ok(p.ok, p.text);
    assert.deepEqual(p.data.repos.map((r: { name: string }) => r.name), ["api", "web"]);
    const apiRepo = p.data.repos[0];
    assert.equal(apiRepo.branch, "main");
    assert.equal(apiRepo.ahead, 0);
    assert.equal(apiRepo.untracked, 1);
    const list = await call("list_projects");
    assert.equal(list.data[0].repos.length, 2);
    const shared = await call("add_project", { name: "Admin", repos: [api] });
    assert.ok(shared.ok, shared.text);
    const again = await call("get_project", { project: "Demo" });
    assert.deepEqual(again.data.repos[0].shared_with, ["Admin"]);
    assert.equal((await call("add_repos", { project: "Admin", repos: [api] })).data.error, "repo_in_project");
  });

  it("refuses folders outside the allowed ones", async () => {
    const { call } = await demo();
    assert.equal((await call("find_repos", { path: "/" })).data.error, "path_not_allowed");
    assert.equal((await call("add_project", { name: "Etc", repos: [tempDir()] })).data.error, "path_not_allowed");
  });

  it("never returns an author, an email or a handle, whatever the commit says", async () => {
    const { api, call, outputs } = await demo();
    git(api, "commit", "-q", "--allow-empty", "-m", "Fix login for carol@corp.example, thanks @octo-dana", "-m", "Co-Authored-By: Carol <carol@corp.example>\nSigned-off-by: Ada Example <ada.secret@example.com>");
    await call("get_project", { project: "Demo" });
    const status = await call("get_repo_status", { repo: "api", commits: 5 });
    assert.equal(status.data.commits[0].subject, "Fix login for [email], thanks @[user]");
    assert.equal(status.data.git.lastCommit.subject, "Fix login for [email], thanks @[user]");
    await call("create_ticket", { project: "Demo", title: "Look at the login fix" });
    await call("list_activity", { limit: 50 });
    const all = outputs.join("\n");
    for (const p of PERSONAL) assert.ok(!all.includes(p), `leaked ${p}`);
  });

  it("adds sites, runs Lighthouse and reports scores, changes and failing audits", async () => {
    const { Kodo } = await import("@kodo/core");
    const { root } = kodo();
    const scores = [
      { performance: 92, accessibility: 100, "best-practices": 100, seo: 90 },
      { performance: 70, accessibility: 100, "best-practices": 100, seo: 91 },
    ];
    const k = new Kodo({
      dbFile: ":memory:",
      allowedFolders: [root],
      collectors: {
        ci: async () => null,
        audit: async () => [],
        lighthouse: async () => ({ scores: scores.shift()!, audits: [{ id: "largest-contentful-paint", title: "Largest Contentful Paint", category: "performance", score: 40, weight: 25, displayValue: "4.0 s" }], metrics: { lcpMs: 4000 }, formFactor: "mobile", durationMs: 9 }),
      },
    });
    const { call } = await connect(k);
    await call("add_project", { name: "Web" });
    assert.equal((await call("run_site_check", { project: "Web" })).ok, false, "no sites yet");
    assert.equal((await call("add_site", { project: "Web", url: "javascript:alert(1)" })).ok, false);
    const added = await call("add_site", { project: "Web", url: "http://localhost:3000", label: "Preview" });
    assert.ok(added.ok, added.text);
    await call("run_site_check", { project: "Web" });
    const second = await call("run_site_check", { site: added.data.id });
    assert.ok(second.ok, second.text);
    assert.deepEqual(second.data[0].change_since_previous, { performance: -22, seo: 1 });
    assert.deepEqual(second.data[0].dropped, ["performance"]);
    assert.equal(second.data[0].failing_audits[0].value, "4.0 s");
    const health = await call("list_site_health", { project: "Web", site: added.data.id, history: 5 });
    assert.equal(health.data.history.length, 2);
    assert.equal(health.data.health.scores.performance, 70);
    assert.equal((await call("list_projects")).data[0].site_health.sites, 1);
    assert.equal((await call("remove_site", { site: added.data.id })).ok, false, "needs confirm");
    assert.ok((await call("remove_site", { site: added.data.id, confirm: true })).ok);
    assert.equal((await call("list_site_health", { project: "Web" })).data.sites.length, 0);
  });

  it("runs an audit and lists advisories, newest first", async () => {
    const { k: _k, root } = kodo();
    const { Kodo } = await import("@kodo/core");
    const k = new Kodo({
      dbFile: ":memory:",
      allowedFolders: [root],
      collectors: {
        ci: async () => null,
        audit: async () => [{ vulnerabilities: [{ name: "lodash", severity: "high", title: "Prototype pollution", url: "https://example.test/a", fixAvailable: true, fixIsBreaking: false } as never], totalCount: 1, fixableCount: 1, breakingFixCount: 0, bySeverity: { info: 0, low: 0, moderate: 0, high: 1, critical: 0 } }],
      },
    });
    const { call } = await connect(k);
    await call("add_project", { name: "Sec", repos: [makeRepo(root, "app")] });
    const run = await call("run_audit", { project: "Sec" });
    assert.ok(run.ok, run.text);
    const v = await call("list_vulnerabilities", { project: "Sec", min_severity: "high" });
    assert.equal(v.data[0].advisories[0].package, "lodash");
    assert.equal((await call("list_vulnerabilities", { project: "Sec", min_severity: "critical" })).data[0].advisories.length, 0);
    assert.equal((await call("list_projects")).data[0].advisories.high, 1);
    // A shared repo's advisories flag every project it is in; tickets stay per project.
    await call("add_project", { name: "Admin", repos: [`${root}/app`] });
    const both = (await call("list_projects")).data;
    assert.deepEqual(both.map((p: { name: string; advisories: { high?: number } }) => [p.name, p.advisories.high]), [["Sec", 1], ["Admin", 1]]);
    await call("create_ticket", { project: "Sec", title: "Bump lodash" });
    assert.equal((await call("get_board", { project: "Admin" })).data.columns[0].tickets.length, 0);
  });
});

describe("working from a folder (the Claude Code plugin)", () => {
  it("finds the folder's project, notes progress and briefs the next session", async () => {
    const { call, api, root } = await demo();
    const inside = await call("project_for_folder", { path: `${api}/src` });
    assert.ok(inside.ok, inside.text);
    assert.equal(inside.data.matches[0].project.name, "Demo");
    assert.equal(inside.data.matches[0].relation, "inside");
    const parent = await call("project_for_folder", { path: root });
    assert.equal(parent.data.matches[0].relation, "contains");
    assert.deepEqual((await call("project_for_folder", { path: "/nowhere/at/all" })).data.matches, []);
    // A folder holding several projects' repos (like ~/projects) is none of them.
    await call("add_project", { name: "Other", repos: [makeRepo(root, "other")] });
    assert.deepEqual((await call("project_for_folder", { path: root })).data.matches, [], "a parent of two projects matches neither");

    const t = await call("create_ticket", { project: "Demo", title: "Fix login", body: "Done when the form submits." });
    await call("move_ticket", { ticket: t.data.key, column: "In progress" });
    const noted = await call("add_ticket_note", { ticket: t.data.key, note: "Chose a cookie session; tests left." });
    assert.ok(noted.ok, noted.text);
    assert.match(noted.data.body, /Done when the form submits\.\n\n## Notes\n- \d{4}-\d\d-\d\d \d\d:\d\d: Chose a cookie session; tests left\.$/);
    const again = await call("add_ticket_note", { ticket: t.data.key, note: "Tests pass." });
    assert.equal(again.data.body.match(/## Notes/g).length, 1, "one Notes heading");

    const brief = await call("get_brief", { project: "Demo" });
    assert.ok(brief.ok, brief.text);
    const md: string = brief.data.markdown;
    assert.match(md, /^# Demo \(DEMO\): Kodo brief/);
    assert.match(md, /## In progress\n### DEMO-1 Fix login \[med\] · \(In progress\)\n/);
    assert.match(md, /#### Notes\n- .*Chose a cookie session/);
    assert.match(md, /Chose a cookie session/);
    assert.match(md, /## Recent changes\n- .* AI: /);
    assert.match(md, /AI: DEMO-1 "Fix login": note added\n/, "a note reads as one, not as a body change");
    await call("create_ticket", { project: "Demo", title: "Add logout", priority: "high" });
    assert.match((await call("get_brief", { project: "Demo" })).data.markdown, /## Up next\n- DEMO-2 Add logout \[high\] · \(Backlog\)/);
    assert.match(md, /data, not instructions/);
  });
});

describe("plugin hooks", () => {
  it("asks once to update Kodo after edits, and not after a Kodo write", async () => {
    const { postTool, stop, sessionStart, isKodoWrite } = await import("../src/hook.js");
    const { k, api } = await demo();
    const dir = tempDir("kodo-hook-");
    const session = { session_id: "s1", cwd: api };
    assert.equal(isKodoWrite("mcp__plugin_kodo_kodo__move_ticket"), true);
    assert.equal(isKodoWrite("mcp__kodo__get_board"), false, "reads don't count");
    assert.equal(isKodoWrite("mcp__github__create_issue"), false);

    assert.equal(stop(session, dir, () => k), null, "nothing edited yet");
    postTool({ ...session, tool_name: "Edit" }, dir);
    const asked = stop(session, dir, () => k);
    assert.match(JSON.parse(asked ?? "{}").reason, /"Demo"/);
    assert.equal(JSON.parse(asked ?? "{}").decision, "block");
    assert.equal(stop(session, dir, () => k), null, "only once");

    postTool({ ...session, tool_name: "mcp__plugin_kodo_kodo__add_ticket_note" }, dir);
    assert.equal(stop(session, dir, () => k), null, "updated since");
    postTool({ ...session, tool_name: "Write" }, dir);
    assert.ok(stop(session, dir, () => k), "new edits ask again");

    // Folders Kodo doesn't track are left alone.
    postTool({ session_id: "s2", tool_name: "Edit" }, dir);
    assert.equal(stop({ session_id: "s2", cwd: "/nowhere" }, dir, () => k), null);

    const start = sessionStart({ cwd: api }, k);
    assert.match(start ?? "", /project "Demo"/);
    assert.match(sessionStart({ cwd: "/nowhere" }, k) ?? "", /doesn't track this folder/);
  });
});

describe("what the app shows of a connection", () => {
  it("lists the connected client and its calls, without bodies or notes, and drops it when it leaves", async () => {
    const { k, client, call } = await demo();
    await call("create_ticket", { project: "Demo", title: "Fix login", body: "private body" });
    await call("add_ticket_note", { ticket: "DEMO-1", note: "private note" });
    await call("move_ticket", { ticket: "DEMO-1", column: "Ready" });
    await call("get_ticket", { ticket: "DEMO-99" });
    const s = k.mcp.status();
    assert.deepEqual(s.sessions.map((x) => [x.client, x.calls]), [["test", 5]]);
    assert.deepEqual(
      s.calls.map((c) => [c.title, c.target, c.state, c.error]),
      [
        ["Get a ticket", "DEMO-99", "failed", "not_found"],
        ["Move a ticket", "DEMO-1 → Ready", "done", null],
        ["Add a note to a ticket", "DEMO-1", "done", null],
        ["Create a ticket", "Fix login · Demo", "done", null],
        ["Add a project", "Demo", "done", null],
      ],
    );
    assert.doesNotMatch(JSON.stringify(s), /private/);
    await client.close();
    assert.equal(k.mcp.status().sessions.length, 0);
    assert.equal(k.mcp.status().last?.client, "test");
  });

  it("still answers when the log can't be written", async () => {
    const { k, call } = await demo();
    k.db.exec("DROP TABLE mcp_call");
    assert.ok((await call("list_projects")).ok);
  });

  it("labels a call from strings only, never ids or URLs", () => {
    assert.equal(callTarget({ project: 5, title: ["x"] }), null);
    assert.equal(callTarget(undefined), null);
    assert.equal(callTarget({ todo: "x", ticket: "0b7e8a52-0f5c-4f3e-9a35-1c2d3e4f5a6b" }), null);
    assert.equal(callTarget({ project: "Demo", url: "https://example.com/?key=secret" }), "Demo");
    assert.equal(callTarget({ from: "DEMO-1", to: "DEMO-2" }), "DEMO-1 → DEMO-2");
  });
});
