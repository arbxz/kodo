import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { McpCall, McpStatus } from "../src/api";
import { chipText, ConnectionPanel } from "../src/components/Connection";
import { useStore } from "../src/store";

const now = new Date().toISOString();
const session = (id: string, client: string) => ({ id, client, version: "1.0", started_at: now, calls: 2, last_call_at: now });
const call = (id: number, over: Partial<McpCall> = {}): McpCall => ({ id, client: "Claude Code", tool: "move_ticket", title: "Move a ticket", target: "KODO-1 → Ready", at: now, duration_ms: 4, state: "done", error: null, ...over });
const show = (status: McpStatus, all = false) => render(<ConnectionPanel status={status} all={all} onToggle={vi.fn()} onConnect={vi.fn()} />);

describe("the AI connection", () => {
  it("names one client, counts several, and says when there is none", () => {
    expect(chipText({ sessions: [], last: null, calls: [] })).toBe("No AI connected");
    expect(chipText({ sessions: [session("a", "Claude Code"), session("b", "Claude Code")], last: null, calls: [] })).toBe("Claude Code connected");
    expect(chipText({ sessions: [session("a", "Claude Code"), session("b", "Claude Desktop")], last: null, calls: [] })).toBe("2 AIs connected");
  });

  it("says each call's state in words, with why it failed", () => {
    show({ sessions: [session("a", "Claude Code")], last: null, calls: [call(3, { state: "running", duration_ms: null }), call(2, { state: "failed", error: "not_found" }), call(1)] });
    expect(screen.getByText("Connected")).toBeVisible();
    expect(screen.getByText("Running")).toBeVisible();
    expect(screen.getByText("Failed: not found")).toBeVisible();
    expect(screen.getByText("Done")).toBeVisible();
  });

  it("offers how to connect when nobody is, and shows six calls until asked for all", () => {
    show({ sessions: [], last: { client: "Claude Desktop", seen_at: now }, calls: Array.from({ length: 9 }, (_, i) => call(9 - i)) });
    expect(screen.getByRole("button", { name: "How to connect" })).toBeVisible();
    expect(screen.getByText(/Claude Desktop was here/)).toBeVisible();
    expect(screen.getAllByRole("listitem")).toHaveLength(6);
    expect(screen.getByRole("button", { name: "Show all 9" })).toHaveAttribute("aria-expanded", "false");
  });

  it("an mcp event reloads the connection only: no toast, no board reload", () => {
    const before = useStore.getState();
    before.changed({ entity: "mcp", id: "", source: "claude" });
    const after = useStore.getState();
    expect(after.mcpVersion).toBe(before.mcpVersion + 1);
    expect(after.version).toBe(before.version);
    expect(after.claude).toBeNull();
  });
});
