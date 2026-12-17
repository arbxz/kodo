import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { BACKUP_SUFFIX, isBackupFile, LEGACY_BACKUP_SUFFIX } from "../src/types.js";

// fujin, renamed from depstorm: a run cut short before the rename can still
// have left its backups behind, under the old name.
describe("isBackupFile", () => {
  it("knows backups under both names and nothing else", () => {
    assert.equal(BACKUP_SUFFIX, ".fujin-backup");
    assert.ok(isBackupFile(`package.json${BACKUP_SUFFIX}`));
    assert.ok(isBackupFile(`pnpm-lock.yaml${LEGACY_BACKUP_SUFFIX}`));
    assert.ok(!isBackupFile("package.json"));
    assert.ok(!isBackupFile("notes.backup"));
  });
});
