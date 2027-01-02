import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MIN_BUSY_MS } from "../src/action";
import { Notices } from "../src/components/Notices";
import { Transfer } from "../src/components/Transfer";
import { useStore } from "../src/store";

const answer = (status: number, body: unknown) => vi.fn(async () => new Response(JSON.stringify(body), { status }));
const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

beforeEach(() => {
  vi.useFakeTimers();
  useStore.setState({ notices: [], claude: null, announcement: "" });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function exportTo(folder: string) {
  fireEvent.change(screen.getByLabelText("Folder to save the export in"), { target: { value: folder } });
  fireEvent.submit(screen.getByLabelText("Folder to save the export in").closest("form")!);
}

describe("feedback for an action", () => {
  it("shows the button working for a moment even when the answer is instant, then a card", async () => {
    const fetch = answer(200, { path: "/tmp/kodo-export.json" });
    vi.stubGlobal("fetch", fetch);
    render(<><Transfer /><Notices /></>);
    exportTo("/tmp");
    await wait(MIN_BUSY_MS - 50);
    expect(screen.getByRole("button", { name: "Exporting…" })).toHaveAttribute("aria-disabled", "true");
    expect(screen.queryByText("Export saved")).toBeNull();
    exportTo("/tmp"); // a second press while it works
    await wait(100);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(screen.getByText("Export saved")).toBeVisible();
    expect(screen.getByRole("button", { name: "Export" })).not.toHaveAttribute("aria-disabled");
    expect(useStore.getState().announcement).toBe("Export saved. /tmp/kodo-export.json.");
    await wait(8100);
    expect(screen.queryByText("Export saved")).toBeNull();
  });

  it("says why it failed in a card and by the form, and a retry clears both", async () => {
    vi.stubGlobal("fetch", answer(400, { error: "invalid", message: "No such folder." }));
    render(<><Transfer /><Notices /></>);
    exportTo("/nope");
    await wait(MIN_BUSY_MS);
    expect(screen.getByText("The export wasn't saved")).toBeVisible();
    expect(screen.getByRole("alert")).toHaveTextContent("No such folder.");
    // The alert by the form is read out already.
    expect(useStore.getState().announcement).toBe("");
    vi.stubGlobal("fetch", answer(200, { path: "/tmp/x.json" }));
    exportTo("/tmp");
    await wait(10);
    expect(screen.queryByText("The export wasn't saved")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("cards", () => {
  const { notify } = useStore.getState();
  it("a failure with no other place on the page stays until dismissed", async () => {
    render(<Notices />);
    act(() => notify({ key: "copy", tone: "failed", title: "Couldn't copy" }));
    await wait(60_000);
    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(screen.queryByText("Couldn't copy")).toBeNull();
  });

  it("stays while the pointer is on it", async () => {
    render(<Notices />);
    act(() => notify({ key: "a", tone: "done", title: "Saved" }));
    const card = screen.getByText("Saved").closest(".notice")!;
    act(() => void card.dispatchEvent(new Event("pointerenter")));
    await wait(20_000);
    expect(screen.getByText("Saved")).toBeVisible();
    act(() => void card.dispatchEvent(new Event("pointerleave")));
    await wait(8100);
    expect(screen.queryByText("Saved")).toBeNull();
  });

  it("the same action replaces its card, and only three show at once", () => {
    render(<Notices />);
    act(() => ["a", "a", "b", "c", "d"].forEach((key, i) => notify({ key, tone: "done", title: `Card ${i}` })));
    expect(screen.getAllByText(/^Card/).map((e) => e.textContent)).toEqual(["Card 2", "Card 3", "Card 4"]);
  });
});
