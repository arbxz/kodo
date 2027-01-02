import { Check, CircleDashed, Loader, X, type LucideIcon } from "lucide-react";
import { useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type ReactNode, type RefObject } from "react";
import type { SaveState } from "../action";
import type { CiRun, SiteCategory } from "../api";

export function Mark() {
  return <span className="mark" aria-hidden="true" />;
}

const SEV: Record<string, [string, string]> = {
  critical: ["Crit", "crit"],
  high: ["High", "high"],
  moderate: ["Mod", ""],
  low: ["Low", ""],
  info: ["Info", ""],
};

export function Severity({ level }: { level: string }) {
  const [word, cls] = SEV[level] ?? [level, ""];
  return <span className={`tag ${cls}`}>{word}</span>;
}

export function Ci({ ci }: { ci: CiRun | null | "unknown" | undefined }) {
  if (!ci || ci === "unknown") {
    return (
      <span className="tag dim" title={ci === "unknown" ? "gh is missing or signed out, or the repo isn't on GitHub" : "No runs for this branch"}>
        <CircleDashed size={12} aria-hidden="true" /> {ci === "unknown" ? "Unknown" : "No runs"}
      </span>
    );
  }
  if (ci.status !== "completed") {
    return (
      <span className="tag">
        <Loader size={12} className="spin" aria-hidden="true" /> Running
      </span>
    );
  }
  const ok = ci.conclusion === "success";
  return (
    <a className={`tag ${ok ? "ok" : "fail"}`} href={ci.url} target="_blank" rel="noreferrer" title={ci.workflow}>
      {ok ? <Check size={12} aria-hidden="true" /> : <X size={12} aria-hidden="true" />} {ok ? "Passed" : "Failed"}
    </a>
  );
}

export function ago(iso: string | null | undefined): string {
  if (!iso) return "never";
  const s = Math.round((Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 48) return `${h} h ago`;
  return `${Math.round(h / 24)} days ago`;
}

const FOCUSABLE = 'a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])';

/**
 * What a modal owes the keyboard: focus moves in when it opens, Tab and
 * Shift+Tab stay inside it, Escape closes it, and focus goes back to
 * whatever opened it.
 */
export function useModal(ref: RefObject<HTMLElement | null>, onClose: () => void, ready = true): void {
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  }, [onClose]);
  useEffect(() => {
    if (!ready) return;
    const prev = document.activeElement as HTMLElement | null;
    const box = ref.current;
    const first = box?.querySelector<HTMLElement>("input, select, textarea, button:not(.icon)");
    if (first) first.focus();
    else box?.focus();
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        close.current();
      } else if (e.key === "Tab" && box) {
        const items = [...box.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => (el.checkVisibility ? el.checkVisibility() : true));
        if (!items.length) return;
        const first = items[0];
        const last = items[items.length - 1];
        if (e.shiftKey && (document.activeElement === first || !box.contains(document.activeElement))) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && (document.activeElement === last || !box.contains(document.activeElement))) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("keydown", key);
      if (prev?.isConnected) prev.focus();
    };
  }, [ref, ready]);
}

export function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const id = useId();
  useModal(ref, onClose);
  return (
    <div className="dialog-wrap" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="dialog" role="dialog" aria-modal="true" aria-labelledby={id} ref={ref} tabIndex={-1}>
        <div className="row" style={{ justifyContent: "space-between" }}>
          <h2 id={id}>{title}</h2>
          <button className="icon ghost" aria-label="Close" onClick={onClose}>
            <X size={16} aria-hidden="true" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

/**
 * Text being edited in a field that saves when it's left. If the saved text
 * changes meanwhile (Claude edits the same todo), an untouched field follows
 * it and an edited one keeps what was typed.
 */
export function useDraft(saved: string, save: (value: string) => unknown): { value: string; set: (v: string) => void; save: () => void } {
  const [value, set] = useState(saved);
  const [base, setBase] = useState(saved);
  if (saved !== base) {
    if (value === base) set(saved);
    setBase(saved);
  }
  return { value, set, save: () => void (value !== base && save(value)) };
}

/** The start of a description, on a card: two lines, without Markdown's marks. */
export function Excerpt({ text }: { text: string }) {
  const plain = text
    .slice(0, 400)
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/^\s*(#{1,6}|[-*+]|>|\d+\.)\s+(\[[ xX]\]\s+)?/gm, "")
    .replace(/\*\*|__|`/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return plain ? <span className="excerpt clamp">{plain}</span> : null;
}

/**
 * A button for something that takes a moment: while `busy` its icon is the
 * spinner and its words say what is happening. It stays focusable (so the
 * keyboard doesn't lose its place), and a press then does nothing.
 */
export function ActionButton({ busy, busyText, icon: Icon, size = 14, onClick, children, className = "", ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { busy: boolean; busyText?: string; icon?: LucideIcon; size?: number }) {
  const Shown = busy ? Loader : Icon;
  return (
    <button
      type="button"
      {...rest}
      className={`${className}${busy ? " busy" : ""}`.trim() || undefined}
      aria-disabled={busy || undefined}
      onClick={(e) => {
        if (busy) e.preventDefault();
        else onClick?.(e);
      }}
    >
      {Shown && <Shown size={size} aria-hidden="true" className={busy ? "spin" : undefined} />}
      {busy && busyText ? busyText : children}
    </button>
  );
}

/** What a drawer says by its name while its fields save one after another (`useSaving`). */
export function Saving({ state }: { state: SaveState }) {
  return (
    <span className="saving label" role="status">
      {state === "saving" && <><Loader size={12} className="spin" aria-hidden="true" /> Saving…</>}
      {state === "saved" && <><Check size={12} aria-hidden="true" /> Saved</>}
      {state === "failed" && <><X size={12} aria-hidden="true" /> Not saved</>}
    </span>
  );
}

export function ErrorLine({ error }: { error: string | null }) {
  return error ? (
    <p className="error" role="alert">
      {error}
    </p>
  ) : null;
}

/** dnd-kit's own words assume its keyboard sensor, which Kodo doesn't use; moves are announced by the boards. */
export function dndA11y(instructions: string) {
  return {
    screenReaderInstructions: { draggable: instructions },
    announcements: { onDragStart: () => undefined, onDragOver: () => undefined, onDragEnd: () => undefined, onDragCancel: () => undefined },
  };
}


/**
 * A box that scrolls sideways on a narrow screen. It takes focus so the
 * keyboard can scroll it too, and is named so that stop makes sense.
 */
export function Scroller({ label, children }: { label: string; children: ReactNode }) {
  return (
    // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex
    <div className="table-wrap" role="region" aria-label={label} tabIndex={0}>
      {children}
    </div>
  );
}

export const CATEGORY_NAMES: Record<SiteCategory, [string, string]> = {
  performance: ["Performance", "Perf"],
  accessibility: ["Accessibility", "A11y"],
  "best-practices": ["Best practices", "Best pr."],
  seo: ["SEO", "SEO"],
};
export const CATEGORIES = Object.keys(CATEGORY_NAMES) as SiteCategory[];

/** Lighthouse's own bands: 90 and up is good, 50 to 89 needs work, under 50 is poor. */
export function band(score: number | null): { word: string; cls: string } {
  if (score === null) return { word: "Not scored", cls: "none" };
  if (score >= 90) return { word: "Good", cls: "good" };
  if (score >= 50) return { word: "Needs work", cls: "fair" };
  return { word: "Poor", cls: "poor" };
}

/** A score as a number with its band in words, so colour is never the only signal. */
export function Score({ category, score, change, dropped, compact = false }: { category: SiteCategory; score: number | null; change?: number; dropped?: boolean; compact?: boolean }) {
  const [name, short] = CATEGORY_NAMES[category];
  const b = band(score);
  return (
    <div className={`score ${b.cls}${compact ? " compact" : ""}`}>
      <b>{score ?? "—"}</b>
      <span className="label">{compact ? <abbr title={name}>{short}</abbr> : name}</span>
      {!compact && <span className="band">{b.word}</span>}
      {!compact && change !== undefined && change !== 0 && (
        <span className={`delta${dropped ? " drop" : ""}`}>
          {change > 0 ? `+${change}` : `−${Math.abs(change)}`} since last run{dropped ? ", dropped" : ""}
        </span>
      )}
    </div>
  );
}
