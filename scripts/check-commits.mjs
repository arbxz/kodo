#!/usr/bin/env node
// Refuses commits that would put personal information on the remote.
//
//   node scripts/check-commits.mjs <rev-range>...     e.g. origin/main..HEAD
//   (the pre-push hook passes the range of each ref being pushed)
//
// For every commit in the ranges:
//   - its author and committer must be listed in .githooks/allowed-identities
//   - its message may name no email address except an allowed one, and none
//     of the identities this machine's git is configured with
//   - its added lines may not contain this machine's git name or email, the
//     user's home folder path or login name, unless they are an allowed identity
// Exits 1 with one line per problem. It reads git only.

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const git = (...args) => execFileSync("git", args, { cwd: process.env.CHECK_COMMITS_CWD ?? root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
const tryGit = (...args) => {
  try {
    return git(...args).trim();
  } catch {
    return "";
  }
};

const allowedFile = process.env.CHECK_COMMITS_ALLOWED ?? path.join(root, ".githooks/allowed-identities");
const allowed = fs
  .readFileSync(allowedFile, "utf8")
  .split("\n")
  .map((l) => l.trim())
  .filter((l) => l && !l.startsWith("#"));
const allowedEmails = new Set(allowed.map((l) => /<([^>]+)>/.exec(l)?.[1]?.toLowerCase()).filter(Boolean));
const allowedNames = new Set(allowed.map((l) => l.replace(/<[^>]*>/, "").trim().toLowerCase()));

// What would identify the person at this keyboard. Anything that is itself an allowed identity is fine.
const words = new Set(
  [
    tryGit("config", "user.name"),
    tryGit("config", "user.email"),
    tryGit("config", "--global", "user.name"),
    tryGit("config", "--global", "user.email"),
    os.homedir(),
    os.userInfo().username.length >= 4 ? os.userInfo().username : "",
  ]
    .map((w) => w.trim())
    .filter((w) => w.length >= 4 && !allowedEmails.has(w.toLowerCase()) && !allowedNames.has(w.toLowerCase())),
);
// Placeholders and generic folders are not personal.
for (const w of words) if (["/root", "/home/user", "root", "user", "runner", "/home/runner"].includes(w)) words.delete(w);

const ranges = process.argv.slice(2);
if (!ranges.length) {
  console.error("usage: check-commits.mjs <rev-range>...");
  process.exit(2);
}

const problems = [];
const SEP = "\x1f";
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const lower = [...words].map((w) => w.toLowerCase());

for (const range of ranges) {
  const shas = git("rev-list", "--no-merges", ...range.split(" ")).split("\n").filter(Boolean);
  for (const sha of shas) {
    const short = sha.slice(0, 7);
    const [an, ae, cn, ce] = git("show", "-s", `--format=%an${SEP}%ae${SEP}%cn${SEP}%ce`, sha).trim().split(SEP);
    for (const [role, name, email] of [["author", an, ae], ["committer", cn, ce]]) {
      if (!allowed.includes(`${name} <${email}>`)) problems.push(`${short}: ${role} is not an allowed identity (see .githooks/allowed-identities)`);
    }
    const message = git("show", "-s", "--format=%B", sha);
    for (const e of message.match(EMAIL) ?? []) {
      if (!allowedEmails.has(e.toLowerCase())) problems.push(`${short}: the message contains an email address`);
    }
    const ml = message.toLowerCase();
    if (lower.some((w) => ml.includes(w))) problems.push(`${short}: the message contains this machine's git name, email or home folder`);

    const added = git("show", "--format=", "--no-color", "--unified=0", sha)
      .split("\n")
      .filter((l) => l.startsWith("+") && !l.startsWith("+++"));
    for (const line of added) {
      const l = line.toLowerCase();
      const hit = lower.find((w) => l.includes(w));
      if (hit) {
        problems.push(`${short}: an added line contains this machine's git name, email, login or home folder`);
        break;
      }
    }
  }
}

if (problems.length) {
  // Never echo the personal value itself: this output can end up in a log.
  console.error([...new Set(problems)].join("\n"));
  console.error(`\n${problems.length} problem(s). Rewrite the commits (e.g. git commit --amend --reset-author with an allowed identity) and push again.`);
  process.exit(1);
}
console.log(`check-commits: ${ranges.join(", ")} clean`);
