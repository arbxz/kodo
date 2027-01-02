import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Kodo, type KodoOptions } from "../../src/kodo.js";

const dirs: string[] = [];

export function tempDir(prefix = "kodo-test-"): string {
  const d = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), prefix)));
  dirs.push(d);
  return d;
}

export function cleanup(): void {
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
}

const ENV = {
  ...process.env,
  GIT_CONFIG_NOSYSTEM: "1",
  // Not os.devNull: git on Windows takes /dev/null but refuses \\.\nul.
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_AUTHOR_NAME: "Ada Example",
  GIT_AUTHOR_EMAIL: "ada.secret@example.com",
  GIT_COMMITTER_NAME: "Bob Committer",
  GIT_COMMITTER_EMAIL: "bob.hidden@example.org",
};

export function git(cwd: string, ...args: string[]): string {
  return execFileSync("git", args, { cwd, env: ENV, encoding: "utf8" });
}

/** A repo with one commit, its author and committer set to identities tests look for. */
export function makeRepo(parent: string, name: string, message = "Initial commit"): string {
  const dir = path.join(parent, name);
  fs.mkdirSync(dir, { recursive: true });
  git(dir, "init", "-q", "-b", "main");
  fs.writeFileSync(path.join(dir, "package.json"), JSON.stringify({ name, version: "1.0.0" }));
  git(dir, "add", ".");
  git(dir, "commit", "-q", "-m", message);
  return dir;
}

export const PERSONAL = ["Ada Example", "ada.secret@example.com", "Bob Committer", "bob.hidden@example.org", "carol@corp.example", "@octo-dana"];

export function kodo(opts: Partial<KodoOptions> = {}): { k: Kodo; root: string } {
  const root = tempDir();
  const k = new Kodo({ dbFile: ":memory:", allowedFolders: [root], ...opts });
  return { k, root };
}
