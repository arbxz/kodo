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

export interface UpdateInfo { version: string; notes: string | null; date: string | null }

interface UpdateState {
  /** The running version; null when this isn't a desktop app that can update itself. */
  current: string | null;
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
      if (check_at_launch) await get().check(true);
    } catch {
      // An app from before the updater: nothing to show.
    }
  },
  async check(quiet = false) {
    const call = invoke();
    if (!call || get().busy) return;
    set({ busy: "checking", message: quiet ? "" : "Checking…" });
    try {
      const info = await atLeast(call<UpdateInfo | null>("check_update"), quiet ? 0 : undefined);
      set({ info, notice: quiet && info !== null, message: info ? `Kodo ${info.version} is available${info.date ? `, released ${info.date}` : ""}.` : quiet ? "" : "You have the latest version." });
    } catch (e) {
      // A check at launch never interrupts: being offline is normal.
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
