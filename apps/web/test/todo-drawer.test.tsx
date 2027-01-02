import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api, type Todo } from "../src/api";
import { TodoDrawer } from "../src/components/TodoDrawer";
import { Excerpt } from "../src/components/ui";
import { useStore } from "../src/store";

const todo: Todo = { id: "t1", title: "Register", notes: "Rs 1,000", column_id: "c1", due: null, project_id: null, priority: "high" };
const drawer = (t: Todo, onClose = vi.fn()) => <TodoDrawer t={t} columns={[{ id: "c1", name: "To do", position: "a", wip_limit: null }]} projects={[]} archiving={false} onArchive={vi.fn()} onClose={onClose} />;

describe("a todo's description", () => {
  const patch = vi.spyOn(api, "patch");
  beforeEach(() => {
    patch.mockReset().mockResolvedValue(undefined);
  });

  it("saves what was typed when Escape closes the drawer", () => {
    const onClose = vi.fn();
    render(drawer(todo, onClose));
    fireEvent.change(screen.getByLabelText("Description"), { target: { value: "Bring the BRN" } });
    fireEvent.keyDown(window, { key: "Escape" });
    expect(patch).toHaveBeenCalledWith("/todos/t1", { notes: "Bring the BRN" });
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("says so in a card when the save fails after the drawer closed", async () => {
    patch.mockRejectedValue(new Error("Kodo isn't running"));
    const notify = vi.spyOn(useStore.getState(), "notify");
    const { unmount } = render(drawer(todo));
    fireEvent.change(screen.getByLabelText("Description"), { target: { value: "Bring the BRN" } });
    fireEvent.keyDown(window, { key: "Escape" });
    unmount();
    await vi.waitFor(() => expect(notify).toHaveBeenCalledWith(expect.objectContaining({ tone: "failed", detail: "Kodo isn't running" })), { timeout: 2000 });
  });

  it("follows an outside edit when untouched, and doesn't write it back", () => {
    const { rerender } = render(drawer(todo));
    rerender(drawer({ ...todo, notes: "Changed by Claude" }));
    expect(screen.getByLabelText("Description")).toHaveValue("Changed by Claude");
    fireEvent.click(screen.getByRole("button", { name: "Close todo" }));
    expect(patch).not.toHaveBeenCalled();
  });

  it("keeps what's being typed when an outside edit arrives", () => {
    const { rerender } = render(drawer(todo));
    fireEvent.change(screen.getByLabelText("Description"), { target: { value: "Mine" } });
    rerender(drawer({ ...todo, notes: "Changed by Claude" }));
    expect(screen.getByLabelText("Description")).toHaveValue("Mine");
  });

  it("reads as plain text on a card, and draws nothing when empty", () => {
    const { container, rerender } = render(<Excerpt text={"## Steps\n- [ ] Pay **Rs 1,000**\n2. See [the form](https://example.com)"} />);
    expect(container).toHaveTextContent("Steps Pay Rs 1,000 See the form");
    rerender(<Excerpt text="  " />);
    expect(container).toBeEmptyDOMElement();
  });
});
