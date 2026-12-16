import { useCallback, useEffect, useState } from "react";
import { create } from "zustand";
import type { ChangeEvent } from "./api";

export type Page = "projects" | "project" | "todos" | "ideas" | "activity" | "settings";
export type Tab = "board" | "code" | "security" | "epics" | "repos";

interface State {
  page: Page;
  projectId: string | null;
  tab: Tab;
  /** Bumped on every change event, so views refetch. */
  version: number;
  live: boolean;
  /** The last change Claude made, shown as a toast. */
  claude: ChangeEvent | null;
  go: (page: Page, projectId?: string | null, tab?: Tab) => void;
  setTab: (tab: Tab) => void;
  changed: (e?: ChangeEvent) => void;
  setLive: (live: boolean) => void;
  dismissClaude: () => void;
}

export const useStore = create<State>((set) => ({
  page: "projects",
  projectId: null,
  tab: "board",
  version: 0,
  live: false,
  claude: null,
  go: (page, projectId = null, tab = "board") => set({ page, projectId, tab }),
  setTab: (tab) => set({ tab }),
  changed: (e) => set((s) => ({ version: s.version + 1, claude: e?.source === "claude" ? e : s.claude })),
  setLive: (live) => set({ live }),
  dismissClaude: () => set({ claude: null }),
}));

/** Load something from the core, again whenever anything changes. */
export function useData<T>(load: () => Promise<T>, deps: unknown[]): { data: T | null; error: string | null; reload: () => void } {
  const version = useStore((s) => s.version);
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [n, setN] = useState(0);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const run = useCallback(load, deps);
  useEffect(() => {
    let alive = true;
    run().then(
      (d) => alive && (setData(d), setError(null)),
      (e: unknown) => alive && setError(e instanceof Error ? e.message : String(e)),
    );
    return () => {
      alive = false;
    };
  }, [run, version, n]);
  return { data, error, reload: () => setN((x) => x + 1) };
}
