// The practices skill's check for secrets and personal info (plugin/skills/practices/templates/check-sensitive.mjs).
// Every value here is made up, and put together at run time so the check doesn't flag this file.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const templates = path.join(root, "plugin/skills/practices/templates");
const script = path.join(templates, "check-sensitive.mjs");
const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "check-sensitive-test-")));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const env = { ...process.env };
// Stop git hooks' GIT_DIR and friends from pointing these commands at the real repo.
for (const k of Object.keys(env)) if (k.startsWith("GIT_")) delete env[k];
Object.assign(env, { GIT_CONFIG_GLOBAL: os.devNull, GIT_CONFIG_NOSYSTEM: "1" });

const glue = (...parts) => parts.join("");
const KEY = glue("gh", "p_", "k7Qz9LmX2vRt4WbY8nHc3JfD6sPg1AeU5oTi");
const MAIL = glue("marie.dupont", "@", "orangemail.fr");
const SAMPLES = {
  "private-key": glue("-----BEGIN RSA ", "PRIVATE KEY-----"),
  "api-key": KEY,
  "url-password": glue("postgres://shop:", "h7Gk2pQz", "@db.shop.io/main"),
  password: glue("const db = { pass", 'word: "', 'tR7vKq92LmZx" }'),
  "payment-card": glue("4539 1488 ", "0343 6467"),
  iban: glue("FR14 2004 1010 ", "0505 0001 3M02 606"),
  email: MAIL,
  phone: glue("+33 6 ", "42 97 18 63"),
  "home-path": glue("/Use", "rs/mdupont/code/shop"),
};

let n = 0;
/** A temp git repo on main, with `files` in its first commit. In `commit`, null deletes a file. */
function repo(files = {}, email = "1+a@users.noreply.github.com") {
  const dir = path.join(tmp, `r${n++}`);
  fs.mkdirSync(dir);
  const write = (file, text) => {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), text);
  };
  const git = (...a) => execFileSync("git", a, { cwd: dir, env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  const commit = (message, changes = {}) => {
    for (const [f, text] of Object.entries(changes)) {
      if (text === null) fs.rmSync(path.join(dir, f));
      else write(f, text);
    }
    git("add", "-A");
    git("commit", "-q", "--allow-empty", "-m", message);
    return git("log", "-1", "--format=%h").trim();
  };
  git("init", "-q", "-b", "main");
  git("config", "user.name", "a");
  git("config", "user.email", email);
  commit("start", files);
  const run = (...a) => {
    const r = spawnSync(process.execPath, [script, ...a], { cwd: dir, env, encoding: "utf8" });
    return { code: r.status, out: r.stdout + r.stderr };
  };
  return { dir, write, git, commit, run };
}

test("finds every kind, with its line, and never prints the value", () => {
  for (const [kind, text] of Object.entries(SAMPLES)) {
    const r = repo({ "src/a.ts": `// one\n${text}\n` }).run();
    assert.equal(r.code, 1, `${kind} not found`);
    assert.match(r.out, new RegExp(`\\[${kind}\\]\\n {4}src/a\\.ts {2}line 2\\n`), kind);
    assert.ok(!r.out.includes(text), `${kind} printed`);
  }
});

test("made-up values, references and role addresses pass", () => {
  const r = repo({
    "a.ts": [
      "const password = process.env.DB_PASSWORD;",
      'const token = "your-token-goes-here-1";',
      'const secretName = "projects/shop/secrets/db-1";',
      "hello@shop.io someone@example.com icon@2x.png react@18.2.0",
      "postgres://postgres:postgres@localhost:5432/app",
      's3_secret_key = "env(S3_SECRET_KEY_1)"',
      "marie@exemple.com",
      "4242 4242 4242 4242",
      "AKIAIOSFODNN7EXAMPLE",
      "/Users/you/code",
      "+1 555 010 0199",
      "https://cdn.io/@scope/pkg@1.2.3",
    ].join("\n"),
    ".env.example": "API_KEY=\n",
  }).run();
  assert.equal(r.code, 0, r.out);
});

test("an .env fails when git has it, and is only listed when ignored", () => {
  assert.match(repo({ ".env": "A=1\n" }).run().out, /\[secret-file\]\n {4}\.env\n/);
  const p = repo({ ".gitignore": ".env\ndist\nnode_modules\n.claude\n" });
  p.write(".env", `TOKEN=${KEY}\n`);
  p.write("dist/app.js", KEY);
  p.write("node_modules/x/a.js", KEY);
  p.write(".claude/worktrees/w/.git", "gitdir: elsewhere\n");
  p.write(".claude/worktrees/w/a.js", KEY);
  p.write("dist/run.log", SAMPLES["home-path"]);
  assert.equal(p.run().code, 0);
  const r = p.run("--saved");
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /Saved on this computer/);
  assert.match(r.out, /dist\/app\.js {2}line 1/);
  assert.doesNotMatch(r.out, /node_modules|worktrees|run\.log/);
});

test("installed packages are skipped even when nothing ignores them", () => {
  const p = repo();
  p.write("node_modules/x/package.json", MAIL);
  assert.equal(p.run().code, 0);
});

test("--history names the commit that introduced a deleted value", () => {
  const p = repo();
  const sha = p.commit("add", { "a.txt": `x\n${KEY}\n`, "old/.env": "A=1\n" });
  p.commit("move", { "a.txt": `${KEY}\n` });
  p.commit("remove", { "a.txt": "x\n", "old/.env": null });
  assert.equal(p.run().code, 0);
  const r = p.run("--history");
  assert.equal(r.code, 1);
  assert.ok(r.out.includes(`a.txt  commit ${sha}:2\n`), r.out);
  assert.ok(r.out.includes(`old/.env  commit ${sha}\n`), r.out);
});

test("--history reads other branches, merges and messages", () => {
  const p = repo({ "a.txt": "1\n" });
  p.git("switch", "-qc", "side");
  p.commit("side", { "a.txt": "2\n" });
  p.git("switch", "-q", "main");
  p.commit(`ask ${MAIL}`, { "a.txt": "3\n" });
  assert.throws(() => p.git("merge", "side"));
  p.commit("merge", { "a.txt": `${KEY}\n` });
  p.commit("clean", { "a.txt": "4\n" });
  p.git("switch", "-qc", "other");
  p.commit("other", { "b c.txt": SAMPLES.phone });
  p.git("switch", "-q", "main");
  const { out } = p.run("--history");
  assert.match(out, /\[api-key\]\n {4}a\.txt/);
  assert.match(out, /\[phone\]\n {4}b c\.txt/);
  assert.match(out, /\[email\]\n {4}\(commit message\)/);
});

test("--commits checks only what those commits add", () => {
  const p = repo({ "old.txt": KEY });
  p.commit("fine", { "b.txt": "ok\n" });
  assert.equal(p.run("--commits", "HEAD~1..HEAD").code, 0);
  p.commit("bad", { "b.txt": `ok\n${MAIL}\n` });
  p.commit("undo", { "b.txt": "ok\n" });
  const r = p.run("--commits", "HEAD~2..HEAD");
  assert.equal(r.code, 1);
  assert.match(r.out, /b\.txt {2}commit \w+:2/);
  assert.doesNotMatch(r.out, /old\.txt/);
});

test("a personal address as the commit's author is reported, not printed", () => {
  const r = repo({}, MAIL).run("--history");
  assert.match(r.out, /\[commit-email\]/);
  assert.ok(!r.out.includes(MAIL));
});

test("sensitive-allow.json accepts by path and kind, with a reason", () => {
  const p = repo({ "contact.md": `${MAIL}\n${KEY}\n` });
  const allow = (...entries) => p.write("sensitive-allow.json", JSON.stringify({ allow: entries }));
  allow({ path: "contact.md", kind: "email", reason: "published" });
  const r = p.run();
  assert.match(r.out, /\[api-key\]/);
  assert.doesNotMatch(r.out, /\[email\]/);
  allow({ path: "contact.md", reason: "both" });
  assert.match(p.run().out, /ok, 2 accepted/);
  allow({ kind: "email", reason: "everywhere" }, { path: "contact.md", kind: "api-key", reason: "revoked" });
  assert.equal(p.run().code, 0);
  for (const bad of [{ path: "contact.md" }, { kind: "api-key", reason: "everywhere" }, { path: "a", kind: "nope", reason: "x" }]) {
    allow(bad);
    assert.equal(p.run().code, 2, JSON.stringify(bad));
  }
});

test("the pre-push template blocks a push that adds a secret, and lets old ones and deletions through", () => {
  const remote = path.join(tmp, "remote.git");
  execFileSync("git", ["init", "-q", "--bare", remote], { env });
  const p = repo({ "old.txt": KEY });
  p.git("remote", "add", "origin", remote);
  p.git("push", "-q", "origin", "main");
  p.commit("hook", {
    ".githooks/pre-push": fs.readFileSync(path.join(templates, "pre-push"), "utf8"),
    "scripts/check-sensitive.mjs": fs.readFileSync(script, "utf8"),
  });
  fs.chmodSync(path.join(p.dir, ".githooks/pre-push"), 0o755);
  p.git("config", "core.hooksPath", ".githooks");
  p.git("push", "-q", "origin", "main", "main:extra");
  p.git("push", "-q", "origin", ":extra");
  p.commit("bad", { "b.txt": KEY });
  assert.throws(() => p.git("push", "-q", "origin", "main:feature"), /\[api-key\]/);
  p.git("reset", "-q", "--hard", "HEAD~1");
  p.git("push", "-q", "origin", "main:feature");
});
