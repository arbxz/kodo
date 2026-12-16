import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import { Ci, Dialog, Severity } from "../src/components/ui";

describe("status is never colour alone (ACCEPTANCE §7)", () => {
  it.each([
    ["critical", "Crit"],
    ["high", "High"],
    ["moderate", "Mod"],
    ["low", "Low"],
    ["info", "Info"],
    ["something-new", "something-new"],
  ])("severity %s reads %s", (level, word) => {
    render(<Severity level={level} />);
    expect(screen.getByText(word)).toBeVisible();
  });

  it.each([
    ["unknown", "Unknown"],
    [null, "No runs"],
    [{ workflow: "ci", status: "in_progress", conclusion: null, url: "https://example.com/1", createdAt: "" }, "Running"],
    [{ workflow: "ci", status: "completed", conclusion: "success", url: "https://example.com/2", createdAt: "" }, "Passed"],
    [{ workflow: "ci", status: "completed", conclusion: "failure", url: "https://example.com/3", createdAt: "" }, "Failed"],
  ] as const)("CI %j reads %s", (ci, word) => {
    render(<Ci ci={ci as never} />);
    expect(screen.getByText(word)).toBeVisible();
  });

  it("icons next to the words are hidden from screen readers", () => {
    const { container } = render(<Ci ci="unknown" />);
    for (const svg of container.querySelectorAll("svg")) expect(svg).toHaveAttribute("aria-hidden", "true");
  });
});

function Harness() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button onClick={() => setOpen(true)}>Open</button>
      {open && (
        <Dialog title="Add project" onClose={() => setOpen(false)}>
          <input aria-label="Folder" />
          <button>Find repos</button>
        </Dialog>
      )}
    </>
  );
}

describe("Dialog", () => {
  it("is a labelled modal that takes focus, keeps Tab inside, closes on Escape and gives focus back", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    const opener = screen.getByRole("button", { name: "Open" });
    await user.click(opener);
    const dialog = screen.getByRole("dialog", { name: "Add project" });
    expect(dialog).toHaveAttribute("aria-modal", "true");
    expect(screen.getByLabelText("Folder")).toHaveFocus();

    await user.tab();
    expect(screen.getByRole("button", { name: "Find repos" })).toHaveFocus();
    await user.tab();
    expect(screen.getByRole("button", { name: "Close" })).toHaveFocus();
    await user.tab();
    expect(screen.getByLabelText("Folder")).toHaveFocus();
    await user.tab({ shift: true });
    expect(screen.getByRole("button", { name: "Close" })).toHaveFocus();

    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(opener).toHaveFocus();
  });
});
