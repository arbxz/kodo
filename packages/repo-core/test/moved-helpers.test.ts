// Tests moved with redactGitError (depstorm test/git.test.ts) and parseGitHubRepo
// (depstorm test/research.test.ts), 2026-12-16. Unchanged apart from imports.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { redactGitError } from "../src/git-redact.js";
import { parseGitHubRepo } from "../src/github.js";

describe("redactGitError", () => {
  it("removes credentials embedded in a remote URL", () => {
    const err = new Error(
      "fatal: unable to access 'https://alice:s3cr3t-token@github.com/o/r.git/'",
    );
    const clean = redactGitError(err);

    assert.ok(!clean.includes("s3cr3t-token"));
    assert.ok(!clean.includes("alice:s3cr3t"));
    assert.match(clean, /\*\*\*/);
  });

  it("removes bare provider tokens", () => {
    const clean = redactGitError(
      "remote: rejected token ghp_AbCdEfGhIjKlMnOpQrStUvWxYz0123 and glpat-XYZ1234567890abc",
    );

    assert.ok(!clean.includes("ghp_AbCdEfGhIjKlMnOpQrStUvWxYz0123"));
    assert.ok(!clean.includes("glpat-XYZ1234567890abc"));
  });

  it("leaves ordinary messages intact", () => {
    assert.equal(redactGitError("merge conflict in src.js"), "merge conflict in src.js");
  });
});

describe("parseGitHubRepo", () => {
  it("reads GitHub repository URLs in the registry's forms", () => {
    const want = { owner: "isaacs", repo: "node-tar" };
    assert.deepEqual(parseGitHubRepo("git+https://github.com/isaacs/node-tar.git"), want);
    assert.deepEqual(parseGitHubRepo("git@github.com:isaacs/node-tar.git"), want);
    assert.deepEqual(parseGitHubRepo("https://github.com/isaacs/node-tar/tree/main/x"), want);
    assert.equal(parseGitHubRepo("https://gitlab.com/a/b"), null);
  });
});
