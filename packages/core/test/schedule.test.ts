import assert from "node:assert/strict";
import { it } from "node:test";
import { auditDue, checkDue, lastDailySlot, lastSlot } from "../src/schedule.js";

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

it("finds the latest daily 09:00 at or before now", () => {
  assert.equal(lastDailySlot(local(16, 12), { hour: 9 }).getTime(), local(16, 9).getTime());
  assert.equal(lastDailySlot(local(16, 9), { hour: 9 }).getTime(), local(16, 9).getTime());
  assert.equal(lastDailySlot(local(16, 8, 59), { hour: 9 }).getTime(), local(15, 9).getTime());
  assert.equal(lastDailySlot(local(1, 3), { hour: 9 }).getTime(), new Date(2026, 10, 30, 9).getTime());
});

it("checks once a day, catching up a missed day once", () => {
  assert.equal(checkDue(null, local(16, 12)), true);
  assert.equal(checkDue(local(16, 9, 1).toISOString(), local(16, 23)), false);
  assert.equal(checkDue(local(16, 8).toISOString(), local(16, 10)), true);
  // Asleep for three days: due once, then not again until the next 09:00.
  assert.equal(checkDue(local(12, 10).toISOString(), local(16, 7)), true);
  assert.equal(checkDue(local(16, 7, 1).toISOString(), local(16, 8)), false);
});
