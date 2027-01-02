#!/usr/bin/env node
// Checks that a release tag matches the version in every file that carries
// it, then prints that version's section of CHANGELOG.md. The release workflow
// (.github/workflows/release.yml) runs it on the tag.
//
//   node scripts/release-notes.mjs v0.2.0
//   node scripts/release-notes.mjs            only check that the files agree
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const PACKAGES = ["package.json", "apps/desktop/package.json", "apps/web/package.json", "packages/core/package.json", "packages/mcp/package.json", "packages/repo-core/package.json"];
const TAURI = "apps/desktop/src-tauri";

/** The version each file carries, or null when it can't be found. */
export function readVersions(root) {
  const read = (file) => fs.readFileSync(path.join(root, file), "utf8");
  const find = (file, re) => re.exec(read(file))?.[1] ?? null;
  return {
    ...Object.fromEntries([...PACKAGES, `${TAURI}/tauri.conf.json`].map((f) => [f, JSON.parse(read(f)).version ?? null])),
    [`${TAURI}/Cargo.toml`]: find(`${TAURI}/Cargo.toml`, /^\[package\][^[]*?^version = "([^"]+)"/m),
    [`${TAURI}/Cargo.lock`]: find(`${TAURI}/Cargo.lock`, /^name = "kodo-desktop"\r?\nversion = "([^"]+)"/m),
    "packages/mcp/src/server.ts": find("packages/mcp/src/server.ts", /VERSION = "([^"]+)"/),
  };
}

/** What should stop a release of `version`, empty when nothing does. */
export function problems(version, versions) {
  if (!/^\d+\.\d+\.\d+$/.test(version)) return [`${version} is not a version (X.Y.Z)`];
  return Object.entries(versions).filter(([, v]) => v !== version).map(([file, v]) => `${file} has ${v ?? "no version"}, expected ${version}`);
}

/** The body of `## [version]` in the changelog, or null. */
export function section(changelog, version) {
  const parts = changelog.split(/^## \[/m).slice(1);
  const found = parts.find((p) => p.startsWith(`${version}]`));
  return found?.slice(found.indexOf("\n") + 1).trim() || null;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
  const versions = readVersions(root);
  const tag = process.argv[2];
  const version = tag?.replace(/^v/, "") ?? versions["package.json"];
  const wrong = problems(version, versions);
  const notes = section(fs.readFileSync(path.join(root, "CHANGELOG.md"), "utf8"), version);
  if (tag && !notes) wrong.push(`CHANGELOG.md has no section for ${version}`);
  for (const w of wrong) console.error(`release-notes: ${w}`);
  if (wrong.length) process.exitCode = 1;
  else if (tag) console.log(notes);
}
