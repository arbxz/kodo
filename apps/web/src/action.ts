import { useCallback, useRef, useState } from "react";
import { useStore, type Notice } from "./store";

/**
 * How long a started action shows as working, at least. Most of Kodo's calls
 * answer in a few milliseconds, which reads as a flicker rather than as work
 * done. The call itself isn't delayed, only what the button and card say.
 */
export const MIN_BUSY_MS = 500;

export const words = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Settle as `work` does, but no sooner than `ms` from now. */
export async function atLeast<T>(work: Promise<T>, ms = MIN_BUSY_MS): Promise<T> {
  const [result] = await Promise.allSettled([work, new Promise((r) => setTimeout(r, ms))]);
  if (result.status === "rejected") throw result.reason;
  return result.value;
}

export type Said = Omit<Notice, "id" | "key" | "tone">;

interface Options<T> {
  /** The card once it worked. Leave it out when the page itself shows the result. */
  done?: (value: T) => Said | null;
  /** The failure card's title; the reason goes under it. */
  failed: string;
  /** Where the page shows the reason by the form. Called with null as the action starts. */
  onError?: (message: string | null) => void;
}

/**
 * Runs what a form or button does and says how it went: `busy(key)` while it
 * works, then a card. A second press of the same action while it runs is ignored.
 */
export function useAction() {
  const [running, setRunning] = useState<ReadonlySet<string>>(new Set());
  const now = useRef(new Set<string>());
  const run = useCallback(async <T>(key: string, work: () => Promise<T>, { done, failed, onError }: Options<T>): Promise<{ ok: true; value: T } | { ok: false }> => {
    if (now.current.has(key)) return { ok: false };
    const { notify, clearNotice } = useStore.getState();
    now.current.add(key);
    setRunning(new Set(now.current));
    clearNotice(key);
    onError?.(null);
    try {
      const value = await atLeast(work());
      const said = done?.(value);
      if (said) notify({ key, tone: "done", ...said });
      return { ok: true, value };
    } catch (e) {
      onError?.(words(e));
      // An error line by the form is an alert already, so the card isn't read out as well.
      notify({ key, tone: "failed", title: failed, detail: words(e), silent: Boolean(onError) });
      return { ok: false };
    } finally {
      now.current.delete(key);
      setRunning(new Set(now.current));
    }
  }, []);
  return { busy: (key: string) => running.has(key), run };
}
