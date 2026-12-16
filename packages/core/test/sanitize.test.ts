import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import { COMMIT_FORMAT, IDENTITY_PLACEHOLDERS, commitLogArgs, readCommits, sanitizeText } from "../src/sanitize.js";
import { PERSONAL, cleanup, git, makeRepo, tempDir } from "./helpers/fixtures.js";

after(cleanup);

describe("commit reader", () => {
  it("never asks git for an identity field", () => {
    const args = commitLogArgs(10).join(" ");
    for (const p of IDENTITY_PLACEHOLDERS) assert.ok(!args.includes(p), `asked for ${p}`);
    assert.ok(!COMMIT_FORMAT.includes("%a") && !COMMIT_FORMAT.includes("%c" + "n"));
  });

  it("returns commits with no author, committer, email, handle or trailer", async () => {
    const repo = makeRepo(tempDir(), "app", "Initial commit");
    git(repo, "commit", "-q", "--allow-empty", "-m", "Fix login for @octo-dana (thanks carol@corp.example)\n\nDetails here.\n\nSigned-off-by: Ada Example <ada.secret@example.com>\nCo-Authored-By: Bob Committer <bob.hidden@example.org>");
    const commits = await readCommits(repo, 10);
    assert.equal(commits.length, 2);
    const out = JSON.stringify(commits);
    for (const p of PERSONAL) assert.ok(!out.includes(p), `leaked ${p}`);
    assert.equal(commits[0].subject, "Fix login for @[user] (thanks [email])");
    assert.equal(commits[0].body, "Details here.");
    assert.match(commits[0].sha, /^[0-9a-f]{7,}$/);
    assert.ok(!Number.isNaN(Date.parse(commits[0].date)));
  });

  it("returns nothing for a repo with no commits", async () => {
    const dir = tempDir();
    git(dir, "init", "-q");
    assert.deepEqual(await readCommits(dir, 5), []);
  });
});

describe("sanitizeText", () => {
  it("keeps ordinary text, versions and package scopes", () => {
    assert.equal(sanitizeText("Bump @types/node to 22.1 and fix #12"), "Bump @types/node to 22.1 and fix #12");
    assert.equal(sanitizeText("Release v1.2.3"), "Release v1.2.3");
  });

  it("drops every trailer kind, case-insensitively", () => {
    const s = sanitizeText("Subject\n\nreviewed-by: X <x@y.io>\nAcked-By: Z\nTested-by: Q\nCc: R");
    assert.equal(s, "Subject");
  });
});
