import { describe, expect, it } from "vitest";
import { isNoteAdded } from "../src/pages/Activity";

describe("activity wording", () => {
  it("calls an appended ticket note a note, not a body change", () => {
    expect(isNoteAdded("Body", "Body\n\n## Notes\n- 2026-12-18 11:32: Did it.")).toBe(true);
    expect(isNoteAdded("Body\n\n## Notes\n- 2026-12-18 11:32: A.", "Body\n\n## Notes\n- 2026-12-18 11:32: A.\n- 2026-12-18 12:00: B.")).toBe(true);
    expect(isNoteAdded("Body", "Body rewritten")).toBe(false);
    expect(isNoteAdded(undefined, "x")).toBe(false);
  });
});
