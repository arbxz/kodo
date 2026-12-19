import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ImportPreview, summary, type ImportReport } from "../src/components/Transfer";

const report = (over: Partial<ImportReport> = {}): ImportReport => ({
  dry_run: true,
  projects: { added: 2, already_here: 0, renamed: [], prefixes: [] },
  epics: 1, tickets: 14, links: 2, todos: 1, ideas: 3, sites: 0, site_runs: 0, already_here: 0,
  repos: { linked: [], missing: [], missing_parent: null },
  ...over,
});

describe("import preview", () => {
  it("says what will come in, and what is already here", () => {
    expect(summary(report())).toBe("Will add 2 projects, 14 tickets, 1 todo, 3 ideas, 0 sites.");
    expect(summary(report({ dry_run: false, already_here: 1 }))).toBe("Added 2 projects, 14 tickets, 1 todo, 3 ideas, 0 sites. 1 item is already here and stays as it is.");
    expect(summary(report({ already_here: 4 }))).toMatch(/4 items are already here and stay as they are\.$/);
  });

  it("names renamed projects and repos not found here, in words", () => {
    render(
      <ImportPreview
        report={report({
          projects: { added: 1, already_here: 0, renamed: [{ from: "Shop", to: "Shop (imported)" }], prefixes: [{ project: "Shop (imported)", from: "SHOP", to: "SHOP2" }] },
          repos: { linked: [], missing: [{ name: "shop", path: "/Users/a/code/shop", reason: "not found on this computer" }], missing_parent: "/Users/a/code" },
        })}
      />,
    );
    expect(screen.getByText(/was already here, so this one comes in as Shop \(imported\)/)).toBeVisible();
    expect(screen.getByText(/tickets become SHOP2-1/)).toBeVisible();
    expect(screen.getByText(/1 repo not found here/)).toBeVisible();
    expect(screen.getByText("/Users/a/code/shop")).toBeVisible();
  });
});
