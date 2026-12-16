import { describe, expect, it } from "vitest";
import { useStore } from "../src/store";

describe("announcements", () => {
  it("a repeat of the same words is still a change, so it is read again", () => {
    const { announce } = useStore.getState();
    announce("KODO-1 moved to Done.");
    const first = useStore.getState().announcement;
    announce("KODO-1 moved to Done.");
    const second = useStore.getState().announcement;
    expect(first).toContain("KODO-1 moved to Done.");
    expect(second).not.toBe(first);
    expect(second.replace("​", "")).toBe(first.replace("​", ""));
  });
});
