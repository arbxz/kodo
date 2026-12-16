import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { between, spread } from "../src/position.js";

describe("between", () => {
  it("always lands strictly between its neighbours", () => {
    const keys = spread(5);
    for (let i = 1; i < keys.length; i++) assert.ok(keys[i - 1] < keys[i]);
    let lo = keys[0];
    const hi = keys[1];
    for (let n = 0; n < 200; n++) {
      const m = between(lo, hi);
      assert.ok(lo < m && m < hi, `${lo} < ${m} < ${hi}`);
      lo = m;
    }
  });

  it("handles open ends and adjacent digits", () => {
    assert.ok(between(null, "1") < "1");
    assert.ok(between("9", "a") > "9" && between("9", "a") < "a");
    assert.ok(between("z", null) > "z");
    assert.throws(() => between("b", "a"));
  });

  it("never ends a key in 0", () => {
    let hi = "1";
    for (let n = 0; n < 50; n++) {
      hi = between(null, hi);
      assert.notEqual(hi.at(-1), "0");
    }
  });
});
