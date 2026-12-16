import { Check, CircleDashed, Loader, X } from "lucide-react";
import { useEffect, useRef, type ReactNode } from "react";
import type { CiRun } from "../api";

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

export function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    ref.current?.querySelector<HTMLElement>("input, select, textarea, button")?.focus();
    const key = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("keydown", key);
      prev?.focus();
    };
  }, [onClose]);
  return (
    <div className="dialog-wrap" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="dialog" role="dialog" aria-modal="true" aria-label={title} ref={ref}>
        <div className="row" style={{ justifyContent: "space-between" }}>
          <h2>{title}</h2>
          <button className="icon ghost" aria-label="Close" onClick={onClose}>
            <X size={16} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function ErrorLine({ error }: { error: string | null }) {
  return error ? (
    <p className="error" role="alert">
      {error}
    </p>
  ) : null;
}
