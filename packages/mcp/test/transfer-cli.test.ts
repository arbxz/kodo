import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { after, describe, it } from "node:test";
import { Kodo } from "@kodo/core";
import { runTransfer } from "../src/transfer-cli.js";
import { cleanup, makeRepo, tempDir } from "./helpers/fixtures.js";

after(cleanup);

async function run(argv: string[], db: string): Promise<{ code: number; out: string; err: string }> {
  let out = "";
  let err = "";
  const code = await runTransfer(argv, db, (s) => (out += s), (s) => (err += s));
  return { code, out, err };
}

describe("kodo-mcp export and import", () => {
  it("exports one install to stdout and imports it into another, remapping the repo folder", async () => {
    const oldRoot = tempDir();
    const repo = makeRepo(oldRoot, "site");
    const from = path.join(tempDir(), "kodo.db");
    const a = new Kodo({ dbFile: from, allowedFolders: [oldRoot] });
    await a.createProject({ name: "Site", repoPaths: [repo] }, "ui");
    a.createTicket({ project: "site", title: "Fix header", repo: "site" }, "ui");
    a.close();

    const exported = await run(["export"], from);
    assert.equal(exported.code, 0, exported.err);
    const file = path.join(tempDir(), "kodo.json");
    fs.writeFileSync(file, exported.out);

    const newRoot = tempDir();
    makeRepo(newRoot, "site");
    const to = path.join(tempDir(), "kodo.db");
    new Kodo({ dbFile: to, allowedFolders: [newRoot] }).close();

    const dry = await run(["import", file, "--dry-run"], to);
    assert.equal(dry.code, 0, dry.err);
    assert.match(dry.err, /Would add 1 project/);
    assert.match(dry.err, new RegExp(`--from ${oldRoot.replace(/[\\^$.*+?()[\]{}|]/g, "\\$&")} --to`));

    const done = await run(["import", file, "--from", oldRoot, "--to", newRoot], to);
    assert.equal(done.code, 0, done.err);
    assert.match(done.err, /Added 1 project\(s\), 1 ticket/);
    const b = new Kodo({ dbFile: to });
    assert.equal(b.repos(b.project("site").id)[0].path, path.join(newRoot, "site"));
    assert.ok(b.ticket("SITE-1").repo_id);
    b.close();
  });

  it("says what went wrong and exits 1", async () => {
    const db = path.join(tempDir(), "kodo.db");
    assert.equal((await run(["import"], db)).code, 1);
    assert.equal((await run(["import", "/nope/missing.json"], db)).code, 1);
    assert.match((await run(["import", "x.json", "--from", "/a"], db)).err, /go together/);
  });
});
