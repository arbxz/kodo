import assert from "node:assert/strict";
import { it } from "node:test";
import { auditDue, lastSlot } from "../src/schedule.js";

const MON9 = { day: 1, hour: 9 };
// 2026-12-16 is a Wednesday.
const local = (d: number, h: number, m = 0) => new Date(2026, 11, d, h, m);

it("finds the latest Monday 09:00 at or before now", () => {
  assert.equal(lastSlot(local(16, 12), MON9).getTime(), local(14, 9).getTime());
  assert.equal(lastSlot(local(14, 9), MON9).getTime(), local(14, 9).getTime());
  assert.equal(lastSlot(local(14, 8, 59), MON9).getTime(), local(7, 9).getTime());
  assert.equal(lastSlot(local(13, 23), MON9).getTime(), local(7, 9).getTime());
});

it("is due once per slot, and when never audited", () => {
  assert.equal(auditDue(null, local(16, 12)), true);
  assert.equal(auditDue(local(10, 10).toISOString(), local(16, 12), MON9), true);
  assert.equal(auditDue(local(14, 9, 5).toISOString(), local(16, 12), MON9), false);
  assert.equal(auditDue(local(14, 9, 5).toISOString(), local(21, 9), MON9), true);
});
