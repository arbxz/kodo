import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { after, describe, it } from "node:test";
import { KodoError } from "../src/errors.js";
import { PERSONAL, cleanup, git, kodo, makeRepo, tempDir } from "./helpers/fixtures.js";

after(cleanup);

function code(fn: () => unknown): string {
  try {
    fn();
  } catch (err) {
    if (err instanceof KodoError) return err.code;
    throw err;
  }
  return "no error";
}

async function codeAsync(fn: () => Promise<unknown>): Promise<string> {
  try {
    await fn();
  } catch (err) {
    if (err instanceof KodoError) return err.code;
    throw err;
  }
  return "no error";
}

describe("projects and repos", () => {
  it("discovers every repo under an added folder, and creates a project from them", async () => {
    const { k, root } = kodo();
    makeRepo(root, "api");
    makeRepo(root, "web");
    const found = await k.discover(root);
    assert.deepEqual(found.map((f) => f.name).sort(), ["api", "web"]);
    const p = await k.createProject({ name: "Demo", repoPaths: found.map((f) => f.path) }, "ui");
    assert.equal(p.prefix, "DEMO");
    assert.equal(k.repos(p.id).length, 2);
    assert.deepEqual(k.columns(p.id).map((c) => c.name), ["Backlog", "Ready", "In progress", "Review", "Done"]);
  });

  it("finds every repo under a parent folder, with or without a package.json", async () => {
    const { k, root } = kodo();
    makeRepo(root, "api");
    const plain = path.join(root, "clients", "infra");
    fs.mkdirSync(plain, { recursive: true });
    git(plain, "init", "-q");
    fs.mkdirSync(path.join(root, "node_modules", "dep", ".git"), { recursive: true });
    assert.deepEqual((await k.discover(root)).map((f) => path.relative(root, f.path)).sort(), ["api", path.join("clients", "infra")]);
  });

  it("refuses paths outside the allowed folders, after following symlinks", async () => {
    const { k, root } = kodo();
    const outside = makeRepo(tempDir(), "elsewhere");
    fs.symlinkSync(outside, path.join(root, "link"));
    assert.equal(await codeAsync(() => k.createProject({ name: "X", repoPaths: [outside] }, "ui")), "path_not_allowed");
    assert.equal(await codeAsync(() => k.createProject({ name: "Y", repoPaths: [path.join(root, "link")] }, "ui")), "path_not_allowed");
    assert.equal(await codeAsync(() => k.discover(outside)), "path_not_allowed");
  });

  it("shares a repo between projects, once per project", async () => {
    const { k, root } = kodo();
    const api = makeRepo(root, "shared-api");
    const one = await k.createProject({ name: "One", repoPaths: [api] }, "ui");
    const two = await k.createProject({ name: "Two", repoPaths: [api] }, "ui");
    const [r1] = k.repos(one.id);
    const [r2] = k.repos(two.id);
    assert.equal(r1.id, r2.id, "one repo row, so it is audited once");
    assert.deepEqual(k.projectsOf(r1.id).map((p) => p.name), ["One", "Two"]);
    assert.deepEqual((await k.discover(root))[0].inProjects, ["One", "Two"]);
    assert.equal(await codeAsync(() => k.addRepos("One", [api], "ui")), "repo_in_project");

    // Taking it out of one project unscopes that project's tickets only.
    const t1 = k.createTicket({ project: "One", title: "a", repo: "shared-api" }, "ui");
    const t2 = k.createTicket({ project: "Two", title: "b", repo: "shared-api" }, "ui");
    k.removeRepo("One", r1.id, "ui");
    assert.equal(k.ticket(t1.key).repo_id, null);
    assert.equal(k.ticket(t2.key).repo_id, r1.id);
    assert.equal(k.repos(two.id).length, 1);
    k.removeRepo("Two", r1.id, "ui");
    assert.equal(code(() => k.repo(r1.id)), "not_found");
  });
});

describe("tickets, dependencies and moves", async () => {
  const { k } = kodo();
  const p = await k.createProject({ name: "Kodo" }, "ui");

  it("numbers tickets per project and never reuses a number", () => {
    const a = k.createTicket({ project: "kodo", title: "A" }, "ui");
    const b = k.createTicket({ project: "kodo", title: "B" }, "ui");
    assert.deepEqual([a.key, b.key], ["KODO-1", "KODO-2"]);
    k.archiveTicket(b.key, true, "ui");
    assert.equal(k.createTicket({ project: "kodo", title: "C" }, "ui").key, "KODO-3");
    assert.equal(k.ticket("kodo-1").id, a.id);
  });

  it("refuses to close a ticket while a blocker is open, and names it", () => {
    k.link("KODO-1", "KODO-3", "blocks", "claude");
    assert.deepEqual(k.view(k.ticket("KODO-3")).blocked_by, ["KODO-1"]);
    let err: KodoError | undefined;
    try {
      k.moveTicket("KODO-3", { column: "done" }, "claude");
    } catch (e) {
      err = e as KodoError;
    }
    assert.equal(err?.code, "blocked");
    assert.deepEqual(err?.details.blockers, ["KODO-1"]);
    assert.match(err?.message ?? "", /KODO-3 is blocked by KODO-1/);
    k.moveTicket("KODO-1", { column: "Done" }, "claude");
    assert.ok(k.ticket("KODO-1").closed_at);
    k.moveTicket("KODO-3", { column: "Done" }, "claude");
  });

  it("rejects cycles and self-links", () => {
    const x = k.createTicket({ project: p.id, title: "X" }, "ui").key;
    const y = k.createTicket({ project: p.id, title: "Y" }, "ui").key;
    const z = k.createTicket({ project: p.id, title: "Z" }, "ui").key;
    k.link(x, y, "blocks", "ui");
    k.link(y, z, "blocks", "ui");
    assert.equal(code(() => k.link(z, x, "blocks", "ui")), "cycle");
    assert.equal(code(() => k.link(x, x, "relates", "ui")), "invalid");
    k.link(z, x, "relates", "ui");
    assert.deepEqual(k.view(k.ticket(x)).relates, [z]);
  });

  it("moves a card by writing only its own row", () => {
    const keys = ["M1", "M2", "M3"].map((t) => k.createTicket({ project: p.id, title: t, column: "Ready" }, "ui").key);
    const before = new Map((k.db.prepare("SELECT id, position FROM ticket").all() as { id: string; position: string }[]).map((r) => [r.id, r.position]));
    k.moveTicket(keys[2], { column: "Ready", before: keys[0] }, "ui");
    const after = k.db.prepare("SELECT id, position FROM ticket").all() as { id: string; position: string }[];
    const changed = after.filter((r) => before.get(r.id) !== r.position);
    assert.equal(changed.length, 1);
    const ready = k.board(p.id).columns.find((c) => c.name === "Ready");
    assert.deepEqual(ready?.tickets.map((t) => t.title), ["M3", "M1", "M2"]);
  });

  it("validates fields and refuses archiving without confirm", () => {
    assert.equal(code(() => k.createTicket({ project: p.id, title: " " }, "ui")), "invalid");
    assert.equal(code(() => k.createTicket({ project: p.id, title: "P", priority: "urgent" }, "ui")), "invalid");
    assert.equal(code(() => k.archiveTicket("KODO-2", false, "ui")), "confirm_required");
    assert.equal(code(() => k.moveTicket("KODO-2", { column: "Nope" }, "ui")), "not_found");
  });
});

describe("todos, ideas and search", () => {
  it("has a todo board with no project", () => {
    const { k } = kodo();
    const t = k.addTodo({ title: "Renew domain", due: "2026-12-31" }, "claude");
    assert.equal(k.todoBoard().columns[0].todos[0].id, t.id);
    k.updateTodo(t.id, { column: "done" }, "ui");
    assert.equal(k.todoBoard().columns.at(-1)?.todos[0].title, "Renew domain");
    assert.equal(code(() => k.addTodo({ title: "x", due: "next week" }, "ui")), "invalid");
  });

  it("captures ideas up to 10,000 characters with tags", () => {
    const { k } = kodo();
    const i = k.captureIdea({ text: "a".repeat(10000), tags: ["UX", "ux", "later"] }, "claude");
    assert.deepEqual(i.tags, ["ux", "later"]);
    assert.equal(code(() => k.captureIdea({ text: "a".repeat(10001) }, "claude")), "invalid");
    assert.equal(k.ideas({ tag: "later" }).length, 1);
  });

  it("finds tickets, todos and ideas, treating % and _ literally", async () => {
    const { k } = kodo();
    await k.createProject({ name: "S" }, "ui");
    k.createTicket({ project: "s", title: "Fix 100% CPU" }, "ui");
    k.addTodo({ title: "CPU check" }, "ui");
    k.captureIdea({ text: "Graph CPU over time" }, "ui");
    assert.equal(k.search("cpu").length, 3);
    assert.equal(k.search("100%").length, 1);
    assert.equal(k.search("%").length, 1);
  });
});

describe("activity and undo", () => {
  it("logs every write with its source and undoes a move", async () => {
    const { k } = kodo();
    await k.createProject({ name: "U" }, "ui");
    const t = k.createTicket({ project: "u", title: "Undo me" }, "claude");
    k.moveTicket(t.key, { column: "Review" }, "claude");
    const [move] = k.listActivity(1);
    assert.equal(move.source, "claude");
    assert.equal(move.entity, "ticket");
    k.undo(move.id, "ui");
    assert.equal(k.board("u").columns[0].tickets[0].key, t.key);
    assert.equal(code(() => k.undo(move.id, "ui")), "conflict");
  });

  it("undoes a link and a creation", async () => {
    const { k } = kodo();
    await k.createProject({ name: "L" }, "ui");
    const a = k.createTicket({ project: "l", title: "A" }, "ui");
    const b = k.createTicket({ project: "l", title: "B" }, "ui");
    k.link(a.key, b.key, "blocks", "claude");
    k.undo(k.listActivity(1)[0].id, "ui");
    assert.deepEqual(k.view(k.ticket(b.key)).blocked_by, []);
    const idea = k.captureIdea({ text: "oops" }, "claude");
    const created = k.listActivity(5).find((x) => x.entity_id === idea.id);
    k.undo(created!.id, "ui");
    assert.equal(k.ideas().length, 0);
  });
});

describe("privacy across output channels", () => {
  it("keeps names and emails out of repo status and the activity log", async () => {
    const { k, root } = kodo({
      collectors: {
        gitStatus: async () => ({ branch: "main", detached: false, upstream: null, ahead: 0, behind: 0, changed: 0, untracked: 0, stashes: 0, lastTag: null, lastCommit: null, repo: "o/r", fetchedAt: null }),
        ci: async () => undefined,
      },
    });
    const repo = makeRepo(root, "app", "Ship it, thanks @octo-dana\n\nSigned-off-by: Ada Example <ada.secret@example.com>\nCc: carol@corp.example");
    const p = await k.createProject({ name: "Priv", repoPaths: [repo] }, "ui");
    const status = await k.projectCode(p.id);
    assert.equal(status[0].ci, "unknown");
    const channels = JSON.stringify(status) + JSON.stringify(k.listActivity(100));
    for (const s of PERSONAL) assert.ok(!channels.includes(s), `leaked ${s}`);
    assert.equal(status[0].commits[0].subject, "Ship it, thanks @[user]");
  });
});

describe("security", () => {
  const vuln = (name: string, severity: "high" | "low", fix = true) => ({ name, severity, title: `${name} issue`, url: `https://github.com/advisories/${name}`, range: "*", fixAvailable: fix, fixIsBreaking: false });
  const result = (vs: ReturnType<typeof vuln>[]) => ({ vulnerabilities: vs, totalCount: vs.length, fixableCount: 0, breakingFixCount: 0, bySeverity: { info: 0, low: 0, moderate: 0, high: 0, critical: 0 } });

  it("stores advisories, marks the ones new since the last audit, and drops fixed ones", async () => {
    let next = [result([vuln("tar", "high")])];
    let t = 0;
    const { k, root } = kodo({ collectors: { audit: async () => next as never }, now: () => new Date(Date.UTC(2026, 11, 16, 9, t++)) });
    const repo = makeRepo(root, "app");
    const p = await k.createProject({ name: "Sec", repoPaths: [repo] }, "ui");
    const id = k.repos(p.id)[0].id;
    await k.runAudit(id);
    assert.deepEqual(k.security(p.id)[0].advisories.map((a) => [a.package, a.is_new]), [["tar", false]]);
    next = [result([vuln("tar", "high"), vuln("minimist", "low")])];
    await k.runAudit(id);
    assert.deepEqual(k.security(p.id)[0].advisories.map((a) => [a.package, a.is_new]), [["tar", false], ["minimist", true]]);
    next = [result([vuln("minimist", "low")])];
    await k.runAudit(id);
    assert.deepEqual(k.security(p.id)[0].advisories.map((a) => a.package), ["minimist"]);
  });

  it("keeps the last advisories when an audit fails, and records the error", async () => {
    let fail = false;
    const { k, root } = kodo({ collectors: { audit: async () => { if (fail) throw new Error("npm exploded"); return [result([vuln("tar", "high")])] as never; } } });
    const p = await k.createProject({ name: "Fail", repoPaths: [makeRepo(root, "app")] }, "ui");
    const id = k.repos(p.id)[0].id;
    await k.runAudit(id);
    fail = true;
    const run = await k.runAudit(id);
    assert.equal(run.error, "npm exploded");
    assert.equal(k.security(p.id)[0].advisories.length, 1);
  });
});

describe("changes from another process", () => {
  it("announces another connection's writes once, and its own not twice", async () => {
    const root = tempDir();
    const file = path.join(tempDir(), "kodo.db");
    const { Kodo } = await import("../src/kodo.js");
    const desktop = new Kodo({ dbFile: file, allowedFolders: [root] });
    const claude = new Kodo({ dbFile: file });
    try {
      const repo = makeRepo(root, "api");
      const p = await desktop.createProject({ name: "Demo", repoPaths: [repo] }, "ui");
      const seen: { entity: string; id: string; source: string }[] = [];
      desktop.events.on("change", (e) => seen.push(e));
      desktop.watchExternal(20);
      const mine = desktop.createTicket({ project: p.id, title: "Mine" }, "ui");
      const t = claude.createTicket({ project: "Demo", title: "From Claude" }, "claude");
      claude.moveTicket(t.key, { column: "Review" }, "claude");
      await new Promise((r) => setTimeout(r, 120));
      assert.deepEqual(seen, [
        { entity: "ticket", id: mine.id, source: "ui" },
        { entity: "ticket", id: t.id, source: "claude" },
        { entity: "ticket", id: t.id, source: "claude" },
      ]);
      assert.equal(desktop.board(p.id).columns.find((c) => c.name === "Review")?.tickets[0]?.key, "DEMO-2");
    } finally {
      claude.close();
      desktop.close();
    }
  });
});

describe("package scope and needs you", () => {
  it("scopes a ticket to one package in its repo, and clears it with the repo", async () => {
    const { k, root } = kodo();
    await k.createProject({ name: "Mono", repoPaths: [makeRepo(root, "mono")] }, "ui");
    assert.equal(code(() => k.createTicket({ project: "Mono", title: "x", package: "@acme/ui" }, "ui")), "invalid");
    const t = k.createTicket({ project: "Mono", title: "Button focus ring", repo: "mono", package: "@acme/ui" }, "ui");
    assert.equal(t.package, "@acme/ui");
    assert.equal(code(() => k.updateTicket(t.key, { package: "Not A Name" }, "ui")), "invalid");
    assert.equal(k.updateTicket(t.key, { repo: null }, "ui").package, null);
  });

  it("needs you for critical or high advisories, or a flagged open ticket, and not for lower ones", async () => {
    let severity = "moderate";
    const { k, root } = kodo({
      collectors: {
        audit: async () => [{ vulnerabilities: [{ name: "pkg", severity, title: "Bad", url: "", fixAvailable: false, fixIsBreaking: false } as never], totalCount: 1, fixableCount: 0, breakingFixCount: 0, bySeverity: { info: 0, low: 0, moderate: 0, high: 0, critical: 0 } }],
      },
    });
    const p = await k.createProject({ name: "App", repoPaths: [makeRepo(root, "app")] }, "ui");
    const [repo] = k.repos(p.id);
    await k.runAudit(repo.id);
    assert.equal(k.needsYou("App").needs_you, false);
    severity = "high";
    await k.runAudit(repo.id);
    assert.deepEqual(k.needsYou("App"), { needs_you: true, advisories: { critical: 0, high: 1 }, tickets: [] });

    severity = "low";
    await k.runAudit(repo.id);
    const t = k.createTicket({ project: "App", title: "Pick a licence", needs_you: true }, "ui");
    assert.deepEqual(k.needsYou("App"), { needs_you: true, advisories: { critical: 0, high: 0 }, tickets: [t.key] });
    k.moveTicket(t.key, { column: "Done" }, "ui");
    assert.equal(k.needsYou("App").needs_you, false, "a done ticket no longer needs you");
    assert.equal(code(() => k.updateTicket(t.key, { needs_you: "yes" as never }, "ui")), "invalid");
  });
});

describe("dashboard: favourites, last opened, top tickets", () => {
  it("lists favourites first, undoes a star, and keeps opening out of the activity log", async () => {
    let t = 0;
    const { k } = kodo({ now: () => new Date(Date.UTC(2026, 11, 17, 9, t++)) });
    await k.createProject({ name: "Alpha" }, "ui");
    const zulu = await k.createProject({ name: "Zulu" }, "ui");
    assert.deepEqual(k.listProjects().map((p) => p.name), ["Alpha", "Zulu"]);
    k.setFavorite("zulu", true, "ui");
    assert.deepEqual(k.listProjects().map((p) => [p.name, p.favorite]), [["Zulu", 1], ["Alpha", 0]]);
    assert.equal(code(() => k.setFavorite("zulu", "yes" as never, "ui")), "invalid");
    k.undo(k.listActivity(1)[0].id, "ui");
    assert.equal(k.project("zulu").favorite, 0);
    const before = k.listActivity(50).length;
    const opened = k.markOpened(zulu.id);
    assert.match(opened.last_opened_at ?? "", /^2026-12-17T09:\d\d:00.000Z$/);
    assert.equal(k.listActivity(50).length, before);
  });

  it("picks the top open tickets by priority, then needs-you, then number, and skips done ones", async () => {
    const { k } = kodo();
    await k.createProject({ name: "Top" }, "ui");
    const add = (title: string, priority: string, needs_you = false) => k.createTicket({ project: "top", title, priority, needs_you } as never, "ui");
    add("low one", "low");
    const done = add("done high", "high");
    add("med a", "med");
    add("high plain", "high");
    add("med flagged", "med", true);
    k.moveTicket(done.key, { column: "Done" } as never, "ui");
    assert.deepEqual(k.topTickets("top").map((x) => x.title), ["high plain", "med flagged", "med a"]);
    assert.deepEqual(k.topTickets("top", 1)[0], { id: k.topTickets("top")[0].id, key: "TOP-4", title: "high plain", priority: "high", column: "Backlog", needs_you: false });
  });
});

describe("project order", () => {
  it("seeds positions by name, moves within a group, refuses across groups, and undoes", async () => {
    const { k } = kodo();
    for (const n of ["Bravo", "Alpha", "Charlie", "Delta"]) await k.createProject({ name: n }, "ui");
    const names = () => k.listProjects().map((p) => p.name);
    assert.deepEqual(names(), ["Bravo", "Alpha", "Charlie", "Delta"], "new projects go last");
    k.moveProject("delta", { before: "bravo" }, "ui");
    assert.deepEqual(names(), ["Delta", "Bravo", "Alpha", "Charlie"]);
    k.moveProject("delta", { after: "alpha" }, "ui");
    assert.deepEqual(names(), ["Bravo", "Alpha", "Delta", "Charlie"]);
    k.setFavorite("charlie", true, "ui");
    assert.deepEqual(names(), ["Charlie", "Bravo", "Alpha", "Delta"]);
    assert.equal(code(() => k.moveProject("bravo", { before: "charlie" }, "ui")), "invalid");
    k.moveProject("bravo", {}, "ui");
    assert.deepEqual(names(), ["Charlie", "Alpha", "Delta", "Bravo"]);
    k.undo(k.listActivity(1)[0].id, "ui");
    assert.deepEqual(names(), ["Charlie", "Bravo", "Alpha", "Delta"]);
    // Dragged into the pinned row: pinned and placed in one step, undone in one.
    k.moveProject("delta", { before: "charlie", favorite: true }, "ui");
    assert.deepEqual(names(), ["Delta", "Charlie", "Bravo", "Alpha"]);
    k.undo(k.listActivity(1)[0].id, "ui");
    assert.deepEqual(names(), ["Charlie", "Bravo", "Alpha", "Delta"]);
  });

  it("gives projects from before ordering a position, alphabetically", async () => {
    const file = path.join(tempDir(), "kodo.db");
    const { Kodo } = await import("../src/kodo.js");
    const a = new Kodo({ dbFile: file });
    for (const n of ["Zed", "Amy"]) await a.createProject({ name: n }, "ui");
    a.close();
    const { DatabaseSync } = await import("node:sqlite");
    const raw = new DatabaseSync(file);
    raw.exec("UPDATE project SET position = NULL");
    raw.close();
    const b = new Kodo({ dbFile: file });
    assert.deepEqual(b.listProjects().map((p) => [p.name, p.position !== null]), [["Amy", true], ["Zed", true]]);
    b.close();
  });
});

describe("todo priority and project", () => {
  it("defaults to med, validates, and moves between projects", async () => {
    const { k } = kodo();
    const p = await k.createProject({ name: "Home" }, "ui");
    const t = k.addTodo({ title: "Call the bank", priority: "high", project: "home" }, "ui");
    assert.equal(t.priority, "high");
    assert.equal(t.project_id, p.id);
    assert.equal(k.addTodo({ title: "Plain" }, "ui").priority, "med");
    assert.equal(code(() => k.addTodo({ title: "x", priority: "urgent" }, "ui")), "invalid");
    const moved = k.updateTodo(t.id, { priority: "low", project: null }, "claude");
    assert.equal(moved.priority, "low");
    assert.equal(moved.project_id, null);
  });
});

describe("checks", () => {
  it("keeps each repo's check, sums them per project, and says which repos are due", async () => {
    let t = 0;
    const { k, root } = kodo({
      now: () => new Date(Date.UTC(2026, 11, 17, 9, t++)),
      collectors: { audit: async () => [], ci: async () => ({ conclusion: "failure" }) as never },
    });
    const p = await k.createProject({ name: "Checked", repoPaths: [makeRepo(root, "one"), makeRepo(root, "two")] }, "ui");
    const [a, b] = k.repos(p.id);
    assert.equal(k.projectCheck(p.id), null);
    assert.equal(k.reposDue(() => true).length, 2);
    const first = await k.checkRepo(a.id);
    assert.equal(first.errors, 0);
    assert.equal(k.projectCheck(p.id), null, "not until every repo has been checked");
    assert.deepEqual(k.reposDue((at) => at === null).map((r) => r.id), [b.id]);
    fs.writeFileSync(path.join(b.path, "new.txt"), "x");
    await k.checkRepo(b.id);
    const sum = k.projectCheck(p.id);
    assert.equal(sum?.changed, 1);
    assert.equal(sum?.at, first.at, "the oldest check");
    assert.equal(k.getSetting<{ changed: number }>(`check:${b.id}`, { changed: -1 }).changed, 1);
  });
});

describe("what's new for AI clients", () => {
  it("gives the changelog, the user's edits since the last visit, and suggestions, then counts them seen", async () => {
    let t = 0;
    const { k } = kodo({ now: () => new Date(Date.UTC(2026, 11, 17, 18, t++)) });
    await k.createProject({ name: "Shop" }, "ui");
    k.setFavorite("shop", true, "ui");
    const first = k.whatsNew();
    assert.equal(first.since, null);
    assert.ok(first.kodo.length > 0 && first.kodo.length <= 3, "a first visit gets the latest few entries");
    assert.ok(first.user_changes.some((c) => c.what === 'created project "Shop"'));
    // Nothing new: empty, and the greeting says so.
    const again = k.whatsNew();
    assert.deepEqual([again.kodo.length, again.user_changes.length], [0, 0]);
    assert.deepEqual(k.unseenCount(), { kodo: 0, user_changes: 0 });
    // The user works in the app; Claude's own edits are not news to Claude.
    const tk = k.createTicket({ project: "shop", title: "Fix checkout", priority: "high" } as never, "ui");
    k.moveTicket(tk.key, { column: "In progress" } as never, "ui");
    k.addTodo({ title: "From Claude" }, "claude");
    k.addTodo({ title: "Overdue thing", due: "2026-12-01" }, "ui");
    assert.equal(k.unseenCount().user_changes, 3);
    const peek = k.whatsNew({ peek: true });
    assert.deepEqual(peek.user_changes.map((c) => c.what), ['created todo "Overdue thing"', 'SHOP-1 "Fix checkout": moved to In progress', 'created SHOP-1 "Fix checkout"']);
    assert.ok(peek.suggestions.some((s) => s.tool === "get_ticket" && s.args?.ticket === "SHOP-1"), "pinned project's high top ticket");
    assert.ok(peek.suggestions.some((s) => s.tool === "list_todos"), "overdue todo");
    assert.equal(k.unseenCount().user_changes, 3, "peek doesn't mark seen");
    k.whatsNew();
    assert.equal(k.unseenCount().user_changes, 0);
  });
});

describe("addedNote", () => {
  it("recognises a note appended by add_ticket_note, and nothing else", async () => {
    const { addedNote } = await import("../src/kodo.js");
    assert.equal(addedNote("Body", "Body\n\n## Notes\n- 2026-12-18 11:32: Did it."), "Did it.");
    assert.equal(addedNote("", "## Notes\n- 2026-12-18 11:32: First."), "First.");
    assert.equal(addedNote("Body\n\n## Notes\n- 2026-12-18 11:32: A.", "Body\n\n## Notes\n- 2026-12-18 11:32: A.\n- 2026-12-18 12:00: B."), "B.");
    assert.equal(addedNote("Body", "Body rewritten"), null);
    assert.equal(addedNote("Body", "Other\n\n## Notes\n- 2026-12-18 11:32: x"), null);
    assert.equal(addedNote(undefined, "x"), null);
  });
});

describe("imports and prefixes", async () => {
  const { k } = kodo();
  await k.createProject({ name: "Bazart monorepo" }, "ui");

  it("returns the open ticket for a source_ref instead of filing it twice", () => {
    const first = k.createTicket({ project: "bazart-monorepo", title: "Land the a11y fixes", source_ref: " git:bazart/kern-sandbox " }, "claude");
    assert.equal(first.source_ref, "git:bazart/kern-sandbox");
    assert.equal(first.existing, undefined);
    const again = k.createTicket({ project: "bazart-monorepo", title: "Land the a11y fixes, reworded", source_ref: "git:bazart/kern-sandbox" }, "claude");
    assert.equal(again.id, first.id);
    assert.equal(again.existing, true);
    assert.equal(again.title, "Land the a11y fixes");
    assert.equal(k.board("bazart-monorepo").columns.flatMap((c) => c.tickets).length, 1);
  });

  it("files a new ticket for a ref once the old one is archived, and never matches an empty ref", () => {
    const t = k.createTicket({ project: "bazart-monorepo", title: "Old", source_ref: "doc:ROADMAP.md#A1" }, "claude");
    k.archiveTicket(t.id, true, "ui");
    assert.notEqual(k.createTicket({ project: "bazart-monorepo", title: "New", source_ref: "doc:ROADMAP.md#A1" }, "claude").id, t.id);
    const blank = k.createTicket({ project: "bazart-monorepo", title: "No ref", source_ref: "  " }, "claude");
    assert.equal(blank.source_ref, null);
    assert.notEqual(k.createTicket({ project: "bazart-monorepo", title: "No ref either", source_ref: "" }, "claude").id, blank.id);
  });

  it("refuses to give a second open ticket the same ref, and can clear one", () => {
    const a = k.createTicket({ project: "bazart-monorepo", title: "A", source_ref: "github:arbxz/bazart#4" }, "claude");
    const b = k.createTicket({ project: "bazart-monorepo", title: "B" }, "claude");
    assert.equal(code(() => k.updateTicket(b.id, { source_ref: "github:arbxz/bazart#4" }, "claude")), "conflict");
    assert.equal(k.updateTicket(a.id, { source_ref: null }, "claude").source_ref, null);
    assert.equal(k.updateTicket(b.id, { source_ref: "github:arbxz/bazart#4" }, "claude").source_ref, "github:arbxz/bazart#4");
  });

  it("keeps prefixes unique: a digit for a derived one, a refusal for an asked-for one", async () => {
    const twin = await k.createProject({ name: "Bazart CI fix" }, "ui");
    assert.equal(twin.prefix, "BAZAR2");
    assert.equal((await k.createProject({ name: "Bazart three" }, "ui")).prefix, "BAZAR3");
    assert.equal(await codeAsync(() => k.createProject({ name: "Other", prefix: "bazart" }, "ui")), "conflict");
    assert.equal(await codeAsync(() => k.createProject({ name: "Blank", prefix: "--" }, "ui")), "invalid");
  });

  it("refuses a key that older projects with a shared prefix both answer to", async () => {
    const old = await k.createProject({ name: "Legacy twin" }, "ui");
    k.db.prepare("UPDATE project SET prefix = 'BAZART' WHERE id = ?").run(old.id);
    const mine = k.createTicket({ project: old.id, title: "Mine" }, "ui");
    assert.equal(mine.key, "BAZART-1");
    assert.equal(code(() => k.ticket("BAZART-1")), "conflict");
    assert.equal(k.ticket(mine.id).title, "Mine");
    k.db.prepare("UPDATE project SET archived_at = ? WHERE id = ?").run(new Date().toISOString(), old.id);
    assert.notEqual(k.ticket("BAZART-1").id, mine.id, "an archived project gives way to the live one");
  });
});
