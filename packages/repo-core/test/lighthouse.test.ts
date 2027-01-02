import { after, describe, it } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { writeFileSync } from "node:fs";
import {
  checkSiteUrl,
  explainLighthouseFailure,
  lighthouseArgs,
  MAX_AUDITS_PER_CATEGORY,
  notOnWindowsPath,
  runLighthouse,
  summarizeLighthouse,
} from "../src/lighthouse.js";
import { cleanupTempDirs, tempDir } from "./helpers/repo.js";

after(cleanupTempDirs);

/** A Lighthouse report written by hand, in the shape of 13.x. */
function report() {
  return {
    lighthouseVersion: "13.9.0",
    finalDisplayedUrl: "http://localhost:3000/",
    categories: {
      performance: {
        score: 0.734,
        auditRefs: [
          { id: "largest-contentful-paint", weight: 25 },
          { id: "first-contentful-paint", weight: 10 },
          { id: "unused-javascript", weight: 0 },
          { id: "render-blocking-insight", weight: 0 },
        ],
      },
      accessibility: {
        score: 0.8,
        auditRefs: [
          { id: "image-alt", weight: 10 },
          { id: "landmark-one-main", weight: 0 },
          { id: "color-contrast", weight: 7 },
          { id: "accesskeys", weight: 0 },
        ],
      },
      "best-practices": { score: 1, auditRefs: [{ id: "is-on-https", weight: 5 }] },
      seo: { score: null, auditRefs: [{ id: "meta-description", weight: 1 }] },
    },
    audits: {
      "largest-contentful-paint": { title: "Largest Contentful Paint", score: 0.42, scoreDisplayMode: "numeric", displayValue: "4.1 s", numericValue: 4123.4 },
      "first-contentful-paint": { title: "First Contentful Paint", score: 0.95, scoreDisplayMode: "numeric", numericValue: 900.2 },
      "unused-javascript": { title: "Reduce unused JavaScript", score: 0.5, scoreDisplayMode: "metricSavings", displayValue: "Est savings of 120 KiB" },
      "render-blocking-insight": { title: "Render blocking", score: 0, scoreDisplayMode: "informative" },
      "image-alt": { title: "Image elements do not have `[alt]` attributes", score: 0, scoreDisplayMode: "binary" },
      "landmark-one-main": { title: "Document does not have a main landmark.", score: 0, scoreDisplayMode: "binary" },
      "color-contrast": { title: "Contrast is fine", score: 1, scoreDisplayMode: "binary" },
      accesskeys: { title: "Accesskeys", score: null, scoreDisplayMode: "notApplicable" },
      "is-on-https": { title: "Uses HTTPS", score: 1, scoreDisplayMode: "binary" },
      "meta-description": { title: "No meta description", score: 0, scoreDisplayMode: "binary" },
      "total-blocking-time": { numericValue: 310.6 },
      "cumulative-layout-shift": { numericValue: 0.04567 },
    },
  };
}

describe("summarizeLighthouse", () => {
  it("rounds category scores to 0-100 and keeps a missing score as null", () => {
    const s = summarizeLighthouse(report());
    assert.deepEqual(s.scores, { performance: 73, accessibility: 80, "best-practices": 100, seo: null });
    assert.equal(s.lighthouseVersion, "13.9.0");
    assert.equal(s.finalUrl, "http://localhost:3000/");
    assert.equal(s.error, undefined);
  });

  it("keeps failing audits, heaviest first, and skips passing, informative and n/a ones", () => {
    const s = summarizeLighthouse(report());
    assert.deepEqual(
      s.audits.map((a) => [a.category, a.id, a.score]),
      [
        ["performance", "largest-contentful-paint", 42],
        ["performance", "unused-javascript", 50],
        ["accessibility", "image-alt", 0],
        ["accessibility", "landmark-one-main", 0],
        ["seo", "meta-description", 0],
      ],
    );
    assert.equal(s.audits[0]?.displayValue, "4.1 s");
  });

  it("reads the main metrics", () => {
    assert.deepEqual(summarizeLighthouse(report()).metrics, {
      fcpMs: 900,
      lcpMs: 4123,
      tbtMs: 311,
      cls: 0.046,
    });
  });

  it("caps the audits kept per category", () => {
    const r = report();
    for (let i = 0; i < 40; i++) {
      r.categories.accessibility.auditRefs.push({ id: `x-${i}`, weight: 1 });
      (r.audits as Record<string, unknown>)[`x-${i}`] = { title: `X ${i}`, score: 0, scoreDisplayMode: "binary" };
    }
    const kept = summarizeLighthouse(r).audits.filter((a) => a.category === "accessibility");
    assert.equal(kept.length, MAX_AUDITS_PER_CATEGORY);
    assert.equal(kept[0]?.id, "image-alt");
  });

  it("reports a runtime error and survives garbage", () => {
    const s = summarizeLighthouse({ runtimeError: { code: "ERRORED_DOCUMENT_REQUEST", message: "Lighthouse was unable to reliably load the page." } });
    assert.match(s.error ?? "", /unable to reliably load/);
    assert.match(summarizeLighthouse({ runtimeError: { code: "CHROME_INTERSTITIAL_ERROR" } }).error ?? "", /Is the site running/);
    assert.deepEqual(summarizeLighthouse(null).audits, []);
    assert.deepEqual(summarizeLighthouse("nope").scores.seo, null);
  });
});

describe("checkSiteUrl", () => {
  it("accepts http and https and drops the fragment", () => {
    assert.deepEqual(checkSiteUrl(" http://localhost:3000/#top "), { url: "http://localhost:3000/" });
    assert.deepEqual(checkSiteUrl("https://example.com/a?b=1"), { url: "https://example.com/a?b=1" });
  });
  it("refuses other schemes, credentials and non-URLs", () => {
    for (const bad of ["file:///etc/passwd", "javascript:alert(1)", "ftp://x", "https://u:p@example.com", "example.com", ""]) {
      assert.ok("error" in checkSiteUrl(bad), bad);
    }
  });
});

describe("lighthouseArgs", () => {
  it("runs headless, quiet, without error reporting, on the four categories", () => {
    const args = lighthouseArgs("http://localhost/", "mobile", false);
    assert.equal(args[0], "http://localhost/");
    assert.ok(args.includes("--no-enable-error-reporting"));
    assert.ok(args.includes("--only-categories=performance,accessibility,best-practices,seo"));
    assert.ok(args.includes("--chrome-flags=--headless=new"));
    assert.ok(!args.includes("--preset=desktop"));
  });
  it("adds the desktop preset and, as root, --no-sandbox", () => {
    const args = lighthouseArgs("http://localhost/", "desktop", true);
    assert.ok(args.includes("--preset=desktop"));
    assert.ok(args.includes("--chrome-flags=--headless=new --no-sandbox"));
  });
});

describe("runLighthouse", () => {
  it("summarises what the CLI prints", async () => {
    const dir = tempDir();
    const script = join(dir, "fake-lh.mjs");
    writeFileSync(script, `process.stdout.write(${JSON.stringify(JSON.stringify(report()))});`);
    const r = await runLighthouse("http://localhost:3000", { cli: { command: process.execPath, args: [script] }, formFactor: "desktop" });
    assert.equal(r.error, undefined);
    assert.equal(r.scores.accessibility, 80);
    assert.equal(r.formFactor, "desktop");
  });

  it("explains a failure instead of scoring zero", async () => {
    const dir = tempDir();
    const script = join(dir, "fake-lh.mjs");
    writeFileSync(script, `console.error("Runtime error encountered: No Chrome installations found."); process.exit(1);`);
    const r = await runLighthouse("http://localhost:3000", { cli: { command: process.execPath, args: [script] } });
    assert.match(r.error ?? "", /No Chrome found/);
    assert.equal(r.scores.performance, null);
  });

  it("says when Lighthouse is missing", async () => {
    const r = await runLighthouse("http://localhost:3000", { cli: { command: "kodo-no-such-lighthouse", args: [] } });
    assert.match(r.error ?? "", /not installed/);
  });

  it("looks for the command on a Windows PATH, where a missing one gives no ENOENT", () => {
    const dir = tempDir();
    writeFileSync(join(dir, "lighthouse.CMD"), "");
    const env = { PATH: `C:\\nowhere;${dir}`, PATHEXT: ".EXE;.CMD" };
    assert.equal(notOnWindowsPath("lighthouse", "win32", env), false);
    assert.equal(notOnWindowsPath("kodo-no-such-lighthouse", "win32", env), true);
    assert.equal(notOnWindowsPath("C:\\node\\node.exe", "win32", env), false);
    assert.equal(notOnWindowsPath("kodo-no-such-lighthouse", "linux", env), false);
  });

  it("refuses a bad URL without running anything", async () => {
    const r = await runLighthouse("file:///etc/passwd", { cli: { command: "false", args: [] } });
    assert.match(r.error ?? "", /http and https/);
  });

  it("explains refused connections", () => {
    assert.match(explainLighthouseFailure("net::ERR_CONNECTION_REFUSED", false), /Is the site running/);
    assert.match(explainLighthouseFailure("Runtime error encountered: Chrome prevented page load with an interstitial.", false), /Is the site running/);
    assert.equal(explainLighthouseFailure("Runtime error encountered: Something odd", false), "Something odd");
  });
});
