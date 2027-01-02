import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { UpdateNotice, Updates } from "../src/components/Updates";
import { useStore } from "../src/store";
import { CHECK_EVERY_MS, useUpdates } from "../src/updates";

const fresh = useUpdates.getState();
const info = { version: "0.3.0", notes: "Faster boards.", date: "2027-02-01" };

/** The desktop app's side: its commands, and the core's setting. */
function desktop(commands: Record<string, () => unknown>, atLaunch = true) {
  const invoke = vi.fn(async (command: string) => commands[command]());
  vi.stubGlobal("__TAURI_INTERNALS__", { invoke });
  const fetch = vi.fn(async (_url: string, init: RequestInit) => new Response(init.method === "PUT" ? String(init.body) : JSON.stringify({ check_at_launch: atLaunch })));
  vi.stubGlobal("fetch", fetch);
  return { invoke, fetch };
}

beforeEach(() => useUpdates.setState(fresh, true));
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("updates", () => {
  it("shows nothing in a browser", async () => {
    await useUpdates.getState().start();
    const { container } = render(<><UpdateNotice /><Updates /></>);
    expect(container).toBeEmptyDOMElement();
  });

  it("finds a newer version at launch, and opens Settings from the notice", async () => {
    desktop({ update_status: () => "0.2.0", check_update: () => info });
    await useUpdates.getState().start();
    render(<><UpdateNotice /><Updates /></>);
    expect(screen.getByText("Kodo 0.3.0 is available.")).toBeVisible();
    expect(screen.getByText("Kodo 0.3.0 is available, released 2027-02-01.")).toBeVisible();
    expect(screen.getByText("Faster boards.")).toBeVisible();
    await userEvent.click(screen.getByRole("button", { name: "See the update" }));
    expect(useStore.getState().page).toBe("settings");
    expect(screen.queryByText("Kodo 0.3.0 is available.")).toBeNull();
  });

  it("says nothing at launch when offline, and why when asked", async () => {
    desktop({ update_status: () => "0.2.0", check_update: () => Promise.reject("no network") });
    await useUpdates.getState().start();
    render(<><UpdateNotice /><Updates /></>);
    expect(screen.queryByText(/no network/)).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Check for updates" }));
    expect(await screen.findByText("Couldn't check for updates: no network")).toBeVisible();
  });

  it("doesn't check at launch when that is off, and saves the choice", async () => {
    const { invoke, fetch } = desktop({ update_status: () => "0.2.0", check_update: () => null }, false);
    await useUpdates.getState().start();
    expect(invoke).not.toHaveBeenCalledWith("check_update");
    render(<Updates />);
    await userEvent.click(screen.getByRole("checkbox", { name: /^Check when Kodo opens/ }));
    expect(fetch).toHaveBeenLastCalledWith("/api/settings/updates", expect.objectContaining({ method: "PUT", body: '{"check_at_launch":true}' }));
    expect(screen.getByRole("checkbox")).toBeChecked();
    await userEvent.click(screen.getByRole("button", { name: "Check for updates" }));
    expect(screen.getByRole("button", { name: "Checking…" })).toHaveAttribute("aria-disabled", "true");
    expect(await screen.findByText("You have the latest version.")).toBeVisible();
  });

  it("looks again every few hours, and doesn't repeat a dismissed notice until there's a newer version", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    let latest: typeof info | null = null;
    const { invoke } = desktop({ update_status: () => "0.2.0", check_update: () => latest });
    /** Four hours later, once the check that starts then has ended. */
    const later = async () => {
      vi.advanceTimersByTime(CHECK_EVERY_MS);
      await new Promise((r) => setTimeout(r, 20));
    };
    const checks = () => invoke.mock.calls.filter(([c]) => c === "check_update").length;
    await useUpdates.getState().start();
    expect(checks()).toBe(1);
    latest = info;
    await later();
    expect(useUpdates.getState().notice).toBe(true);
    useUpdates.getState().dismiss();
    await later();
    expect(checks()).toBe(3);
    expect(useUpdates.getState().notice).toBe(false);
    latest = { ...info, version: "0.4.0" };
    await later();
    expect(useUpdates.getState().notice).toBe(true);
    await useUpdates.getState().setAtLaunch(false);
    await later();
    expect(checks()).toBe(4);
  });

  it("installs, and lets a failed install be tried again", async () => {
    desktop({ update_status: () => "0.2.0", check_update: () => info, install_update: () => Promise.reject("the signature is wrong") });
    await useUpdates.getState().start();
    render(<Updates />);
    await userEvent.click(screen.getByRole("button", { name: "Install and restart" }));
    expect(await screen.findByText("The update didn't install: the signature is wrong")).toBeVisible();
    expect(screen.getByRole("button", { name: "Install and restart" })).toBeEnabled();
  });
});
