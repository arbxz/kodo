import { useCallback, useEffect, useState } from "react";
import { create } from "zustand";
import type { ChangeEvent } from "./api";

export type Page = "projects" | "project" | "todos" | "ideas" | "activity" | "settings";
export type Tab = "board" | "code" | "security" | "health" | "epics" | "repos";

/** A card in the corner saying how an action went (components/Notices.tsx). */
export interface Notice {
  id: number;
  /** The action it is about. A newer card for the same action replaces this one. */
  key: string;
  tone: "done" | "failed";
  title: string;
  detail?: string;
  link?: { label: string; page: Page };
  /** Not read out, because something else on the page already is. */
  silent?: boolean;
}
/** Cards on screen at once; the oldest goes first. */
const MAX_NOTICES = 3;
let lastNotice = 0;

interface State {
  page: Page;
  projectId: string | null;
  tab: Tab;
  /** Bumped on every change event, so views refetch. */
  version: number;
  /** Bumped when an AI client connects, leaves or calls a tool. The board's data is unchanged, so only the connection views reload. */
  mcpVersion: number;
  live: boolean;
  /** The last change Claude made, shown as a toast. */
  claude: ChangeEvent | null;
  go: (page: Page, projectId?: string | null, tab?: Tab) => void;
  setTab: (tab: Tab) => void;
  changed: (e?: ChangeEvent) => void;
  setLive: (live: boolean) => void;
  dismissClaude: () => void;
  /** Said once by the screen reader's polite live region (see App). */
  announcement: string;
  announce: (text: string) => void;
  notices: Notice[];
  /** Show a card and, unless it is silent, announce it. */
  notify: (n: Omit<Notice, "id">) => void;
  dismissNotice: (id: number) => void;
  clearNotice: (key: string) => void;
}

export const useStore = create<State>((set, get) => ({
  page: "projects",
  projectId: null,
  tab: "board",
  version: 0,
  mcpVersion: 0,
  live: false,
  claude: null,
  go: (page, projectId = null, tab = "board") => set({ page, projectId, tab }),
  setTab: (tab) => set({ tab }),
  changed: (e) => set((s) => e?.entity === "mcp" ? { mcpVersion: s.mcpVersion + 1 } : ({ version: s.version + 1, claude: e?.source === "claude" ? e : s.claude })),
  setLive: (live) => set({ live }),
  dismissClaude: () => set({ claude: null }),
  announcement: "",
  // A trailing zero-width space makes a repeat of the same words a change, so it is read again.
  announce: (text) => set((s) => ({ announcement: s.announcement === text ? `${text}\u200b` : text })),
  notices: [],
  notify: (n) => {
    set((s) => ({ notices: [...s.notices.filter((x) => x.key !== n.key), { ...n, id: ++lastNotice }].slice(-MAX_NOTICES) }));
    if (!n.silent) get().announce([n.title, n.detail].filter(Boolean).map((t) => (/[.!?…]$/.test(t!) ? t : `${t}.`)).join(" "));
  },
  dismissNotice: (id) => set((s) => ({ notices: s.notices.filter((n) => n.id !== id) })),
  clearNotice: (key) => set((s) => (s.notices.some((n) => n.key === key) ? { notices: s.notices.filter((n) => n.key !== key) } : s)),
}));

/** Load something from the core, again whenever anything changes. */
export function useData<T>(load: () => Promise<T>, deps: unknown[]): { data: T | null; error: string | null; reload: () => void } {
  const version = useStore((s) => s.version);
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [n, setN] = useState(0);
  // The caller names what the load depends on, as with useEffect.
  // oxlint-disable-next-line react/use-memo, react/exhaustive-deps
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
