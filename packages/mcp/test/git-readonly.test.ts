import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { after, it } from "node:test";
import { TOOLS } from "../src/catalog.js";
import { cleanup, connect, kodo, makeRepo, tempDir } from "./helpers/fixtures.js";

after(cleanup);

/** Git subcommands that only read (fetch updates remote-tracking refs only). */
const READ_ONLY = new Set(["rev-parse", "status", "log", "fetch", "describe", "for-each-ref", "remote", "symbolic-ref", "show-ref", "rev-list", "ls-remote", "config", "stash", "branch", "show", "cat-file", "ls-files", "diff", "name-rev", "merge-base", "worktree"]);

it("runs only read-only git commands, whatever tool is called", async () => {
  const { k, root } = kodo();
  const repo = makeRepo(root, "api");
  const remote = tempDir();
  execFileSync("git", ["init", "-q", "--bare", remote]);
  execFileSync("git", ["-C", repo, "remote", "add", "origin", remote]);
  execFileSync("git", ["-C", repo, "push", "-q", "origin", "main"]);

  // A git that logs every call, first on PATH for everything the tools spawn.
  const realGit = execFileSync("which", ["git"], { encoding: "utf8" }).trim();
  const bin = tempDir();
  const log = path.join(bin, "calls.log");
  fs.writeFileSync(path.join(bin, "git"), `#!/bin/sh\nprintf '%s\\n' "$*" >> "${log}"\nexec "${realGit}" "$@"\n`, { mode: 0o755 });
  process.env.PATH = `${bin}${path.delimiter}${process.env.PATH}`;

  const { call } = await connect(k);
  const samples: Record<string, Record<string, unknown>> = {
    list_projects: {},
    find_repos: { path: root },
    add_project: { name: "Demo", repos: [repo] },
    get_project: { project: "Demo", fetch: true },
    get_repo_status: { repo: "api", fetch: true, commits: 5 },
    get_board: { project: "Demo" },
    run_audit: { project: "Demo" },
    list_vulnerabilities: { project: "Demo" },
  };
  for (const [name, args] of Object.entries(samples)) {
    const r = await call(name, args);
    assert.ok(r.ok, `${name}: ${r.text}`);
  }
  // Every remaining tool, with whatever arguments; failures are fine, writes to git are not.
  for (const t of TOOLS) if (!(t.name in samples)) await call(t.name, {});

  const calls = fs.readFileSync(log, "utf8").trim().split("\n");
  if (process.env.KODO_SHOW_GIT) console.error(calls.join("\n"));
  assert.ok(calls.some((c) => /(^| )fetch( |$)/.test(c)), "fetch should have run");
  for (const line of calls) {
    const words = line.split(" ");
    // Skip global options (-C dir, -c key=value, --no-pager ...) to find the subcommand.
    let i = 0;
    while (i < words.length && words[i].startsWith("-")) i += words[i] === "-C" || words[i] === "-c" ? 2 : 1;
    const sub = words[i];
    assert.ok(READ_ONLY.has(sub), `git ${line}`);
    if (sub === "stash") assert.equal(words[i + 1], "list", `git ${line}`);
    if (sub === "branch") assert.ok(!words.slice(i + 1).some((w) => /^-(d|D|m|M|c|C|f)$|^--(delete|move|copy|force|set-upstream)/.test(w)), `git ${line}`);
    if (sub === "config") assert.ok(words.slice(i + 1).some((w) => /^--(get|list|get-regexp)/.test(w)) || words.length - i === 2, `git ${line}`);
    if (sub === "remote") assert.ok(!["add", "remove", "rm", "rename", "set-url", "prune"].includes(words[i + 1]), `git ${line}`);
  }
});
