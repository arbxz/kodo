import assert from "node:assert/strict";
import path from "node:path";
import { after, describe, it } from "node:test";
import { KodoError } from "../src/errors.js";
import type { Kodo } from "../src/kodo.js";
import { cleanup, kodo, makeRepo } from "./helpers/fixtures.js";

after(cleanup);

async function code(fn: () => Promise<unknown>): Promise<string> {
  try {
    await fn();
  } catch (err) {
    if (err instanceof KodoError) return err.code;
    throw err;
  }
  return "no error";
}

/** A Kodo with one project of each kind of thing, its repo under `root`. */
async function filled(): Promise<{ k: Kodo; root: string; repo: string; projectId: string }> {
  const { k, root } = kodo({
    collectors: {
      lighthouse: async () => ({
        scores: { performance: 91, accessibility: 100, "best-practices": 96, seo: 90 },
        audits: [],
        metrics: { lcpMs: 1800 },
        formFactor: "mobile",
        durationMs: 900,
      }),
    },
  });
  const repo = makeRepo(root, "shop");
  const p = await k.createProject({ name: "Shop", prefix: "SHOP", repoPaths: [repo] }, "ui");
  const epic = k.createEpic({ project: p.id, title: "Checkout" }, "ui");
  const a = k.createTicket({ project: p.id, title: "Pay with card", epic: epic.id, repo: "shop", priority: "high", column: "In progress" }, "ui");
  const b = k.createTicket({ project: p.id, title: "Receipt email", body: "After payment." }, "ui");
  k.link(a.id, b.id, "blocks", "ui");
  k.addTodo({ title: "Renew domain", column: "Doing", project: p.id, due: "2027-01-10" }, "ui");
  k.captureIdea({ text: "Gift cards", tags: ["later"], project: p.id }, "ui");
  const site = k.addSite({ project: p.id, url: "https://shop.example.com" }, "ui");
  await k.runSiteCheck(site.id);
  return { k, root, repo, projectId: p.id };
}

/** Through JSON, as a file would be. */
const viaFile = (k: Kodo) => JSON.parse(JSON.stringify(k.exportData())) as unknown;

describe("export and import", () => {
  it("moves projects, boards, tickets, links, todos, ideas and sites to another install", async () => {
    const { k, root } = await filled();
    const file = viaFile(k);
    const { k: other } = kodo({ allowedFolders: [root] });
    const report = await other.importData(file, {}, "ui");
    assert.equal(report.projects.added, 1);
    assert.deepEqual([report.epics, report.tickets, report.links, report.todos, report.ideas, report.sites, report.site_runs], [1, 2, 1, 1, 1, 1, 1]);
    assert.deepEqual(report.repos.missing, []);

    const board = other.board("shop");
    const inProgress = board.columns.find((c) => c.name === "In progress")!;
    assert.equal(inProgress.tickets[0].key, "SHOP-1");
    assert.equal(inProgress.tickets[0].epic_id, board.epics[0].id);
    assert.equal(inProgress.tickets[0].repo_id, other.repos(board.project.id)[0].id);
    assert.deepEqual(other.view(other.ticket("SHOP-2")).blocked_by, ["SHOP-1"]);
    // Numbering carries on.
    assert.equal(other.createTicket({ project: "shop", title: "Next" }, "ui").key, "SHOP-3");

    const doing = other.todoBoard().columns.find((c) => c.name === "Doing")!;
    assert.equal(doing.todos[0].title, "Renew domain");
    assert.equal(other.ideas()[0].tags[0], "later");
    assert.equal(other.sites("shop")[0].latest?.scores.performance, 91);
  });

  it("skips what is already here, so importing twice changes nothing", async () => {
    const { k, root } = await filled();
    const file = viaFile(k);
    const { k: other } = kodo({ allowedFolders: [root] });
    await other.importData(file, {}, "ui");
    const again = await other.importData(file, {}, "ui");
    assert.equal(again.projects.added, 0);
    assert.equal(again.projects.already_here, 1);
    assert.equal(again.already_here, 2);
    assert.deepEqual([again.tickets, again.todos, again.ideas, again.site_runs], [0, 0, 0, 0]);
    assert.equal(other.listProjects().length, 1);
  });

  it("writes nothing on a dry run, and names repos it can't find with the folder they share", async () => {
    const { k } = await filled();
    const { k: other } = kodo();
    const report = await other.importData(viaFile(k), { dryRun: true }, "ui");
    assert.equal(report.dry_run, true);
    assert.equal(report.projects.added, 1);
    assert.equal(report.repos.missing.length, 1);
    assert.equal(report.repos.missing[0].reason, "not inside an allowed folder");
    assert.equal(other.listProjects().length, 0);
    assert.equal(other.listActivity().length, 0);
  });

  it("finds repos that moved with a folder remap, and imports without the ones still missing", async () => {
    const { k, root } = await filled();
    const file = viaFile(k);
    const { k: other, root: newRoot } = kodo();
    const report0 = await other.importData(file, { dryRun: true }, "ui");
    assert.equal(report0.repos.missing_parent, root);

    makeRepo(newRoot, "shop");
    const report = await other.importData(file, { remap: [{ from: report0.repos.missing_parent!, to: newRoot }] }, "ui");
    assert.deepEqual(report.repos.linked.map((r) => r.path), [path.join(newRoot, "shop")]);
    assert.equal(other.view(other.ticket("SHOP-1")).repo_id, other.repos(other.project("shop").id)[0].id);

    // Without the remap the ticket just loses its repo.
    const { k: third } = kodo();
    await third.importData(file, {}, "ui");
    assert.equal(third.ticket("SHOP-1").repo_id, null);
    assert.equal(third.repos(third.project("shop").id).length, 0);
  });

  it("suggests a Windows export's folder in a form the remap then finds", async () => {
    const { k, root } = await filled();
    const text = JSON.stringify(k.exportData()).replaceAll(JSON.stringify(path.join(root, "shop")), JSON.stringify("C:\\code\\shop"));
    const { k: other, root: newRoot } = kodo();
    const from = (await other.importData(JSON.parse(text), { dryRun: true }, "ui")).repos.missing_parent!;
    assert.equal(from, "C:\\code");
    makeRepo(newRoot, "shop");
    const report = await other.importData(JSON.parse(text), { remap: [{ from, to: newRoot }] }, "ui");
    assert.deepEqual(report.repos.linked.map((r) => r.path), [path.join(newRoot, "shop")]);
  });

  it("renames an imported project whose name is taken here", async () => {
    const { k, root } = await filled();
    const { k: other } = kodo({ allowedFolders: [root] });
    await other.createProject({ name: "Shop" }, "ui");
    other.createTicket({ project: "shop", title: "Here first" }, "ui");
    const report = await other.importData(viaFile(k), {}, "ui");
    assert.deepEqual(report.projects.renamed, [{ from: "Shop", to: "Shop (imported)" }]);
    assert.deepEqual(other.listProjects().map((p) => p.name), ["Shop", "Shop (imported)"]);
    // Its tickets get keys of their own.
    assert.deepEqual(report.projects.prefixes, [{ project: "Shop (imported)", from: "SHOP", to: "SHOP2" }]);
    assert.equal(other.ticket("SHOP2-1").title, "Pay with card");
  });

  it("logs each imported project, so undo archives it", async () => {
    const { k, root } = await filled();
    const { k: other } = kodo({ allowedFolders: [root] });
    await other.importData(viaFile(k), {}, "ui");
    const entry = other.listActivity().find((a) => a.entity === "project")!;
    other.undo(entry.id, "ui");
    assert.equal(other.listProjects().length, 0);
  });

  it("refuses a file that isn't an export, a newer format, or a bad row, and writes nothing", async () => {
    const { k } = await filled();
    const { k: other } = kodo();
    assert.equal(await code(() => other.importData({ hello: 1 }, {}, "ui")), "invalid");
    assert.equal(await code(() => other.importData({ ...(viaFile(k) as object), kodo_export: 2 }, {}, "ui")), "invalid");
    const bad = viaFile(k) as { tickets: Record<string, unknown>[] };
    bad.tickets[1].title = 42;
    assert.equal(await code(() => other.importData(bad, {}, "ui")), "invalid");
    const clash = viaFile(k) as { tickets: Record<string, unknown>[] };
    clash.tickets[1].number = clash.tickets[0].number;
    assert.equal(await code(() => other.importData(clash, {}, "ui")), "invalid");
    assert.equal(await code(() => other.importData(viaFile(k), { remap: "nope" }, "ui")), "invalid");
    assert.equal(other.listProjects(true).length, 0);
    assert.equal(other.todoBoard().columns.flatMap((c) => c.todos).length, 0);
  });

  it("leaves out advisories, checks, the activity log and settings", async () => {
    const { k } = await filled();
    const file = k.exportData() as unknown as Record<string, unknown>;
    for (const key of ["advisories", "activity", "settings"]) assert.equal(key in file, false);
    assert.equal(JSON.stringify(file).includes("allowed_folders"), false);
  });

  it("reads an older export that lacks columns added since", async () => {
    const { k, root } = await filled();
    const file = viaFile(k) as { projects: Record<string, unknown>[]; todos: Record<string, unknown>[] };
    for (const p of file.projects) for (const c of ["favorite", "last_opened_at", "position"]) delete p[c];
    for (const t of file.todos) delete t.priority;
    const { k: other } = kodo({ allowedFolders: [root] });
    await other.importData(file, {}, "ui");
    assert.equal(other.project("shop").favorite, 0);
    assert.ok(other.project("shop").position);
  });

  it("keeps the repo path the file named out of the database when it isn't allowed", async () => {
    const { k } = await filled();
    const { k: other } = kodo();
    await other.importData(viaFile(k), {}, "ui");
    assert.equal((other.db.prepare("SELECT count(*) AS n FROM repo").get() as { n: number }).n, 0);
  });
});
