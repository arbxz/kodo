// The practices skill's media check (plugin/skills/practices/templates/check-media.mjs).
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const script = path.join(root, "plugin/skills/practices/templates/check-media.mjs");
const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "check-media-test-")));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const env = { ...process.env };
// Stop git hooks' GIT_DIR and friends from pointing these commands at the real repo.
for (const k of Object.keys(env)) if (k.startsWith("GIT_")) delete env[k];

let n = 0;
/** A temp git repo holding `files` (path to size in bytes, or text), all staged. */
function repo(files) {
  const dir = path.join(tmp, `r${n++}`);
  const write = (file, content) => {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), typeof content === "number" ? Buffer.alloc(content) : content);
  };
  fs.mkdirSync(dir);
  for (const [file, content] of Object.entries(files)) write(file, content);
  const git = (...a) => execFileSync("git", a, { cwd: dir, env });
  git("init", "-q");
  git("add", "-A");
  const run = (...a) => {
    const r = spawnSync(process.execPath, [script, ...a], { cwd: dir, env, encoding: "utf8" });
    return { code: r.status, out: r.stdout + r.stderr };
  };
  return { write, run, size: (file) => fs.statSync(path.join(dir, file)).size };
}

/** Stands in for sharp: "encodes" to a file of `bytes`. */
const fakeSharp = (bytes) => ({
  ".gitignore": "node_modules\n",
  "package.json": "{}",
  "node_modules/sharp/index.js": `module.exports = () => { const p = new Proxy({}, { get: (_, k) => k === "toFile" ? async (f) => require("fs").writeFileSync(f, Buffer.alloc(${bytes})) : () => p }); return p; };`,
});

test("passes when everything is within budget", () => {
  const r = repo({ "a.png": 1000, "b.mp4": 1000, "c.woff2": 1000 }).run();
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /3 checked, ok/);
});

test("every kind over budget fails with a suggestion", () => {
  const names = ["a.jpg", "a.gif", "a.svg", "a.mp4", "a.wav", "a.ttf", "a.glb", "a.pdf", "a.zip"];
  const r = repo(Object.fromEntries(names.map((f) => [f, 6_000_000]))).run();
  assert.equal(r.code, 1);
  for (const f of names) assert.ok(r.out.includes(`\n${f}  6.0 MB`), `${f} missing in ${r.out}`);
  assert.equal(r.out.match(/ {2}suggestion: \S/g).length, names.length);
});

test("finds inline base64, with its line", () => {
  const r = repo({ "a.css": `a{}\nb{background:url(data:image/png;base64,${"A".repeat(20_000)})}` }).run();
  assert.equal(r.code, 1);
  assert.match(r.out, /a\.css:2 {2}15 KB \(inline budget 8 KB\)/);
});

test("checks new untracked files, not ignored ones, unless given the folder", () => {
  const p = repo({ ".gitignore": "dist\n" });
  p.write("dist/big.png", 400_000);
  assert.equal(p.run().code, 0);
  assert.match(p.run("dist").out, /dist\/big\.png/);
  p.write("new.png", 400_000);
  assert.match(p.run().out, /new\.png/);
});

test("media-budget.json changes budgets and accepts files that have a reason", () => {
  const p = repo({ "a.png": 400_000, "press/b.png": 400_000, "press-kit.png": 400_000 });
  p.write("media-budget.json", JSON.stringify({ allow: [{ path: "press/", reason: "print originals" }] }));
  let r = p.run();
  assert.match(r.out, /2 of 3 over budget, 1 accepted/);
  p.write("media-budget.json", JSON.stringify({ budgetsKB: { image: 500 } }));
  assert.equal(p.run().code, 0);
  p.write("media-budget.json", JSON.stringify({ allow: [{ path: "a.png" }] }));
  r = p.run();
  assert.equal(r.code, 2);
  assert.match(r.out, /reason/);
});

test("--fix replaces an image that gets smaller", () => {
  const p = repo({ ...fakeSharp(100_000), "a.png": 400_000 });
  const r = p.run("--fix");
  assert.equal(r.code, 0, r.out);
  assert.equal(p.size("a.png"), 100_000);
});

test("--fix leaves a file it can't shrink and suggests what to do", () => {
  const p = repo({ ...fakeSharp(390_000), "a.png": 400_000 });
  const r = p.run("--fix");
  assert.equal(r.code, 1);
  assert.equal(p.size("a.png"), 400_000);
  assert.match(r.out, /saves under 10%\n {2}suggestion: convert to AVIF or WebP/);
});

test("--fix never touches a version git has no copy of, or an animated PNG", () => {
  const p = repo({ ...fakeSharp(1000), "changed.png": 10, "anim.png": Buffer.concat([Buffer.from("acTL"), Buffer.alloc(400_000)]) });
  p.write("changed.png", 400_000);
  p.write("new.png", 400_000);
  const r = p.run("--fix");
  assert.equal(r.code, 1);
  assert.equal(p.size("changed.png"), 400_000);
  assert.equal(p.size("new.png"), 400_000);
  assert.equal(p.size("anim.png"), 400_004);
  assert.equal(r.out.match(/git add it first/g).length, 2);
  assert.match(r.out, /animated PNG/);
});

test("--fix without sharp says so", () => {
  const r = repo({ "a.png": 400_000 }).run("--fix");
  assert.equal(r.code, 1);
  assert.match(r.out, /sharp is not installed/);
});

test("PNG stays lossless: sharp's effort, quality and colours options all switch it to a palette", () => {
  const options = /png: \{([^}]*)\}, \/\//.exec(fs.readFileSync(script, "utf8"))[1];
  assert.doesNotMatch(options, /effort|quality|colou?rs|palette/);
});
