// node --test scripts/check-commits.test.mjs
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";

const script = path.join(path.dirname(fileURLToPath(import.meta.url)), "check-commits.mjs");
const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "check-commits-")));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const allowed = path.join(tmp, "allowed");
fs.writeFileSync(allowed, "# test\nClaude <noreply@anthropic.com>\n");
const env = { ...process.env, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null" };
// Stop git hooks' GIT_DIR and friends from pointing these commands at the real repo.
for (const k of Object.keys(env)) if (k.startsWith("GIT_") && !["GIT_CONFIG_NOSYSTEM", "GIT_CONFIG_GLOBAL"].includes(k)) delete env[k];

function repo(name) {
  const dir = path.join(tmp, name);
  fs.mkdirSync(dir);
  const git = (...a) => execFileSync("git", a, { cwd: dir, env, encoding: "utf8" }).trim();
  git("init", "-q", "-b", "main");
  // The person at this keyboard, as git knows them.
  git("config", "user.name", "Jane Example");
  git("config", "user.email", "jane.private@example.org");
  return { dir, git };
}

function commit({ git, dir }, file, text, message, who = ["Claude", "noreply@anthropic.com"]) {
  fs.writeFileSync(path.join(dir, file), text);
  git("add", ".");
  execFileSync("git", ["-c", `user.name=${who[0]}`, "-c", `user.email=${who[1]}`, "commit", "-q", "-m", message], { cwd: dir, env });
}

function check(dir, range = "HEAD") {
  const r = spawnSync(process.execPath, [script, range], { env: { ...env, CHECK_COMMITS_CWD: dir, CHECK_COMMITS_ALLOWED: allowed }, encoding: "utf8" });
  return { code: r.status, out: r.stdout + r.stderr };
}

test("passes commits by an allowed identity with nothing personal in them", () => {
  const r = repo("clean");
  commit(r, "a.txt", "hello\n", "Add a\n\nCo-Authored-By: Claude <noreply@anthropic.com>");
  assert.equal(check(r.dir).code, 0);
});

test("refuses another author, and never prints who it was", () => {
  const r = repo("author");
  commit(r, "a.txt", "hello\n", "Add a", ["Jane Example", "jane.private@example.org"]);
  const { code, out } = check(r.dir);
  assert.equal(code, 1);
  assert.match(out, /author is not an allowed identity/);
  assert.match(out, /committer is not an allowed identity/);
  assert.doesNotMatch(out, /Jane|jane\.private/);
});

test("refuses an email address in a message", () => {
  const r = repo("message");
  commit(r, "a.txt", "hello\n", "Thanks to someone@example.com");
  const { code, out } = check(r.dir);
  assert.equal(code, 1);
  assert.match(out, /message contains an email address/);
});

test("refuses this machine's git name or email in an added line", () => {
  const r = repo("diff");
  commit(r, "a.txt", "hello\n", "Add a");
  commit(r, "b.md", "Maintained by Jane Example\n", "Add b");
  const { code, out } = check(r.dir);
  assert.equal(code, 1);
  assert.match(out, /added line contains/);
  assert.doesNotMatch(out, /Jane/);
  // Only the new commit is named.
  assert.equal(out.match(/: an added line/g).length, 1);
});

test("checks only the range it is given", () => {
  const r = repo("range");
  commit(r, "a.txt", "Jane Example\n", "Old commit");
  const base = r.git("rev-parse", "HEAD");
  commit(r, "b.txt", "fine\n", "New commit");
  assert.equal(check(r.dir, `${base}..HEAD`).code, 0);
});
