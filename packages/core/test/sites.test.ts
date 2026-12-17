import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import type { SiteCheckResult } from "@arbxz/repo-core";
import { KodoError } from "../src/errors.js";
import { MAX_SITES_PER_PROJECT } from "../src/kodo.js";
import { cleanup, kodo } from "./helpers/fixtures.js";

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

function result(scores: [number, number, number, number], extra: Partial<SiteCheckResult> = {}): SiteCheckResult {
  return {
    scores: { performance: scores[0], accessibility: scores[1], "best-practices": scores[2], seo: scores[3] },
    audits: [{ id: "image-alt", title: "Images need alt text", category: "accessibility", score: 0, weight: 10 }],
    metrics: { lcpMs: 2100 },
    formFactor: "mobile",
    durationMs: 1234,
    ...extra,
  };
}

/** A Kodo whose Lighthouse answers from a queue, recording the URLs asked for. */
function withLighthouse(answers: SiteCheckResult[]) {
  const asked: string[] = [];
  const { k } = kodo({
    collectors: {
      lighthouse: async (url) => {
        asked.push(url);
        const next = answers.shift();
        if (!next) throw new Error("no answer queued");
        return next;
      },
    },
  });
  return { k, asked };
}

describe("sites", () => {
  it("adds a site with a checked URL and refuses bad or duplicate ones", async () => {
    const { k } = withLighthouse([]);
    const p = await k.createProject({ name: "Shop" }, "ui");
    const site = k.addSite({ project: p.id, url: "http://localhost:3000#x", label: "Preview" }, "ui");
    assert.equal(site.url, "http://localhost:3000/");
    assert.equal(site.form_factor, "mobile");
    assert.equal(code(() => k.addSite({ project: p.id, url: "http://localhost:3000/" }, "ui")), "conflict");
    assert.equal(k.addSite({ project: p.id, url: "http://localhost:3000/", form_factor: "desktop" }, "ui").form_factor, "desktop");
    assert.equal(code(() => k.addSite({ project: p.id, url: "file:///etc/passwd" }, "ui")), "invalid");
    assert.equal(code(() => k.addSite({ project: p.id, url: "https://user:pw@example.com" }, "ui")), "invalid");
    assert.equal(code(() => k.addSite({ project: p.id, url: "https://example.com", form_factor: "watch" }, "ui")), "invalid");
    assert.equal(k.sites(p.id).length, 2);
  });

  it("caps the sites per project", async () => {
    const { k } = withLighthouse([]);
    const p = await k.createProject({ name: "Many" }, "ui");
    for (let i = 0; i < MAX_SITES_PER_PROJECT; i++) k.addSite({ project: p.id, url: `https://example.com/${i}` }, "ui");
    assert.equal(code(() => k.addSite({ project: p.id, url: "https://example.com/last" }, "ui")), "invalid");
  });

  it("removes a site only with confirm, and undo brings it back", async () => {
    const { k } = withLighthouse([]);
    const p = await k.createProject({ name: "Shop" }, "ui");
    const site = k.addSite({ project: p.id, url: "https://shop.example" }, "claude");
    assert.equal(code(() => k.removeSite(site.id, false, "claude")), "confirm_required");
    k.removeSite(site.id, true, "claude");
    assert.equal(k.sites(p.id).length, 0);
    const removal = k.listActivity(1)[0];
    assert.equal(removal?.entity, "site");
    k.undo(removal!.id, "ui");
    assert.equal(k.sites(p.id).length, 1);
  });

  it("keeps every run, shows the change since the last scored one, and flags drops", async () => {
    const { k, asked } = withLighthouse([
      result([90, 95, 100, 92]),
      result([0, 0, 0, 0], { error: "The page did not load. Is the site running?" }),
      result([80, 94, 100, 92]),
    ]);
    const p = await k.createProject({ name: "Shop" }, "ui");
    const site = k.addSite({ project: p.id, url: "https://shop.example" }, "ui");
    await k.runSiteCheck(site.id);
    const failed = await k.runSiteCheck(site.id);
    assert.equal(failed.latest?.error, "The page did not load. Is the site running?");
    assert.deepEqual(failed.latest?.scores, { performance: null, accessibility: null, "best-practices": null, seo: null }, "a failed run never reads as zero");
    const view = await k.runSiteCheck(site.id);
    assert.deepEqual(asked, ["https://shop.example/", "https://shop.example/", "https://shop.example/"]);
    assert.equal(view.latest?.scores.performance, 80);
    assert.equal(view.previous?.scores.performance, 90, "previous skips the failed run");
    assert.deepEqual(view.drops, ["performance"]);
    assert.equal(view.latest?.audits[0]?.id, "image-alt");
    assert.equal(view.latest?.metrics.lcpMs, 2100);
    assert.equal(k.siteRuns(site.id).length, 3);
    assert.equal(k.siteRuns(site.id, 1).length, 1);
  });

  it("sums health per project: lowest score per category, failures and drops", async () => {
    const { k } = withLighthouse([result([90, 95, 100, 92]), result([60, 99, 80, 100]), result([0, 0, 0, 0], { error: "boom" })]);
    const p = await k.createProject({ name: "Shop" }, "ui");
    assert.deepEqual(k.siteHealth(p.id), { sites: 0, scored: 0, scores: null, checked_at: null, failed: 0, drops: 0 });
    const a = k.addSite({ project: p.id, url: "https://a.example" }, "ui");
    const b = k.addSite({ project: p.id, url: "https://b.example" }, "ui");
    const c = k.addSite({ project: p.id, url: "https://c.example" }, "ui");
    await k.runSiteCheck(a.id);
    await k.runSiteCheck(b.id);
    await k.runSiteCheck(c.id);
    const h = k.siteHealth(p.id);
    assert.deepEqual(h.scores, { performance: 60, accessibility: 95, "best-practices": 80, seo: 92 });
    assert.equal(h.sites, 3);
    assert.equal(h.scored, 2);
    assert.equal(h.failed, 1);
    assert.ok(h.checked_at);
  });

  it("runs one check at a time and refuses the same site twice at once", async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    let active = 0;
    let most = 0;
    const { k } = kodo({
      collectors: {
        lighthouse: async () => {
          active++;
          most = Math.max(most, active);
          await gate;
          active--;
          return result([90, 90, 90, 90]);
        },
      },
    });
    const p = await k.createProject({ name: "Shop" }, "ui");
    const a = k.addSite({ project: p.id, url: "https://a.example" }, "ui");
    const b = k.addSite({ project: p.id, url: "https://b.example" }, "ui");
    const first = k.runSiteCheck(a.id);
    const second = k.runSiteCheck(b.id);
    await assert.rejects(k.runSiteCheck(a.id), (e: unknown) => e instanceof KodoError && e.code === "conflict");
    assert.equal(k.sites(p.id).find((s) => s.id === a.id)?.running, true);
    release();
    await Promise.all([first, second]);
    assert.equal(most, 1);
  });

  it("finds the sites due on the weekly slot", async () => {
    const { k } = withLighthouse([result([90, 90, 90, 90])]);
    const p = await k.createProject({ name: "Shop" }, "ui");
    const a = k.addSite({ project: p.id, url: "https://a.example" }, "ui");
    k.addSite({ project: p.id, url: "https://b.example" }, "ui");
    await k.runSiteCheck(a.id);
    const due = k.sitesDue((at) => at === null).map((s) => s.url);
    assert.deepEqual(due, ["https://b.example/"]);
  });
});
