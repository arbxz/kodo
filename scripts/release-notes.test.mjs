import assert from "node:assert/strict";
import path from "node:path";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import { problems, readVersions, section } from "./release-notes.mjs";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

it("every file that carries Kodo's version agrees", () => {
  const versions = readVersions(root);
  assert.deepEqual(problems(versions["package.json"], versions), []);
});

it("names the files a release tag doesn't match, and refuses a tag that isn't a version", () => {
  assert.deepEqual(problems("0.3.0", { a: "0.3.0", b: "0.2.0", c: null }), ["b has 0.2.0, expected 0.3.0", "c has no version, expected 0.3.0"]);
  assert.equal(problems("next", {}).length, 1);
});

it("takes one version's section of the changelog", () => {
  const log = "# Changelog\n\n## [0.3.0] - 2027-02-01\n\n- New.\n\n## [0.2.0] - 2027-01-02\n\n- Old.\n";
  assert.equal(section(log, "0.3.0"), "- New.");
  assert.equal(section(log, "0.2.0"), "- Old.");
  assert.equal(section(log, "0.2"), null);
});
