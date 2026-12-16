import { describe, expect, it } from "vitest";
import { summary, type RepoCheck } from "../src/pages/Projects";

const ok: RepoCheck = { behind: 0, ahead: 0, changed: 0, ciFailing: false, errors: 0 };

describe("Run checks summary", () => {
  it("says all clear when nothing was found", () => {
    expect(summary([ok, ok])).toBe("All clear");
  });
  it("adds up every repo of the project, in a fixed order", () => {
    expect(summary([{ ...ok, behind: 2, changed: 1 }, { ...ok, behind: 1, ahead: 3, ciFailing: true, errors: 1 }])).toBe("3 behind · 3 to push · 1 uncommitted · CI failing · 1 couldn't be read");
  });
});
