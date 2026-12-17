import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { TopTickets } from "../src/pages/Projects";

describe("favourite cards", () => {
  it("lists the top tickets with their key and priority in words", () => {
    render(
      <TopTickets
        tickets={[
          { id: "1", key: "KODO-4", title: "Fix login", priority: "high", column: "Ready", needs_you: false },
          { id: "2", key: "KODO-9", title: "Tidy docs", priority: "med", column: "Backlog", needs_you: false },
        ]}
      />,
    );
    const items = screen.getAllByRole("listitem");
    expect(items).toHaveLength(2);
    expect(within(items[0]).getByText("KODO-4")).toBeVisible();
    expect(within(items[0]).getByText("High")).toBeVisible();
    expect(within(items[1]).getByText("Med")).toBeVisible();
  });

  it("says so when a favourite has no open tickets", () => {
    render(<TopTickets tickets={[]} />);
    expect(screen.getByText("No open tickets")).toBeVisible();
  });
});
