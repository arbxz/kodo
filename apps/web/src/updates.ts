import { create } from "zustand";
import { atLeast, words } from "./action";
import { api } from "./api";

/**
 * Updates, in the desktop app only. The commands are the app's own
 * (apps/desktop/src-tauri/src/lib.rs); in a browser there is nothing to
 * update, so `current` stays null and no update UI shows.
 */
type Invoke = <T>(command: string) => Promise<T>;
const invoke = (): Invoke | undefined => (window as { __TAURI_INTERNALS__?: { invoke?: Invoke } }).__TAURI_INTERNALS__?.invoke;

/** How often an open Kodo looks again. */
export const CHECK_EVERY_MS = 4 * 60 * 60 * 1000;
let timer: ReturnType<typeof setInterval> | undefined;

export interface UpdateInfo { version: string; notes: string | null; date: string | null }

interface UpdateState {
  /** The running version; null when this isn't a desktop app that can update itself. */
  current: string | null;
  /** Look when Kodo opens, and again every few hours while it is open. */
  atLaunch: boolean;
  info: UpdateInfo | null;
  /** Whether the notice under the top bar shows. */
  notice: boolean;
  busy: "checking" | "installing" | null;
  message: string;
  start: () => Promise<void>;
  check: (quiet?: boolean) => Promise<void>;
  install: () => Promise<void>;
  setAtLaunch: (on: boolean) => Promise<void>;
  dismiss: () => void;
}

export const useUpdates = create<UpdateState>((set, get) => ({
  current: null,
  atLaunch: true,
  info: null,
  notice: false,
  busy: null,
  message: "",
  async start() {
    const call = invoke();
    if (!call || get().current) return;
    try {
      const current = await call<string>("update_status");
      const { check_at_launch } = await api.get<{ check_at_launch: boolean }>("/settings/updates");
      set({ current, atLaunch: check_at_launch });
      clearInterval(timer);
      timer = setInterval(() => {
        if (get().atLaunch) void get().check(true);
      }, CHECK_EVERY_MS);
      if (check_at_launch) await get().check(true);
    } catch {
      // An app from before the updater: nothing to show.
    }
  },
  async check(quiet = false) {
    const call = invoke();
    if (!call || get().busy) return;
    const known = get().info?.version;
    set(quiet ? { busy: "checking" } : { busy: "checking", message: "Checking…" });
    try {
      const info = await atLeast(call<UpdateInfo | null>("check_update"), quiet ? 0 : undefined);
      // A version already shown doesn't bring its notice back once dismissed.
      set({ info, notice: info !== null && (info.version === known ? get().notice : quiet), message: info ? `Kodo ${info.version} is available${info.date ? `, released ${info.date}` : ""}.` : quiet ? "" : "You have the latest version." });
    } catch (e) {
      // A check nobody asked for never interrupts: being offline is normal.
      if (!quiet) set({ message: `Couldn't check for updates: ${words(e)}` });
    } finally {
      set({ busy: null });
    }
  },
  async install() {
    const call = invoke();
    if (!call || get().busy) return;
    set({ busy: "installing", message: "Downloading and installing… Kodo restarts when it's done." });
    try {
      await atLeast(call("install_update"));
    } catch (e) {
      set({ message: `The update didn't install: ${words(e)}` });
    } finally {
      set({ busy: null });
    }
  },
  async setAtLaunch(on) {
    try {
      await api.put("/settings/updates", { check_at_launch: on });
      set({ atLaunch: on });
    } catch (e) {
      set({ message: `Couldn't save that: ${words(e)}` });
    }
  },
  dismiss: () => set({ notice: false }),
}));
