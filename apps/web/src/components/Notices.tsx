import { Bot, Check, TriangleAlert, X } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useStore } from "../store";

const SHOWN_MS = 8000;

/** A card that goes after a while, but never while the pointer or focus is on it. `stays` keeps it until dismissed. */
function Card({ className = "", role, stays = false, onClose, children }: { className?: string; role?: "status"; stays?: boolean; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [held, setHeld] = useState(false);
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  }, [onClose]);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const on = () => setHeld(true);
    const off = () => setHeld(el.matches(":hover") || el.contains(document.activeElement));
    const events: [string, () => void][] = [["pointerenter", on], ["focusin", on], ["pointerleave", off], ["focusout", () => requestAnimationFrame(off)]];
    for (const [e, f] of events) el.addEventListener(e, f);
    return () => {
      for (const [e, f] of events) el.removeEventListener(e, f);
    };
  }, []);
  useEffect(() => {
    if (held || stays) return;
    const t = setTimeout(() => close.current(), SHOWN_MS);
    return () => clearTimeout(t);
  }, [held, stays]);
  return (
    <div className={`notice ${className}`} role={role} ref={ref}>
      {children}
      <button
        type="button"
        className="icon ghost"
        aria-label="Dismiss"
        onClick={() => {
          onClose();
          // The button goes with the card; keep the keyboard in the open dialog, or on the page.
          (document.querySelector<HTMLElement>('[role="dialog"]') ?? document.getElementById("main"))?.focus({ preventScroll: true });
        }}
      >
        <X size={14} aria-hidden="true" />
      </button>
    </div>
  );
}

/**
 * The cards in the corner: how your last actions went, and Claude's latest
 * change. Yours are read out through the app's one live region (`notify`
 * announces them), so they carry no role of their own. A failure stays until
 * dismissed, unless the reason is also on the page by the form.
 */
export function Notices() {
  const { notices, dismissNotice, claude, dismissClaude, go } = useStore();
  if (!notices.length && !claude) return null;
  return (
    <section className="notices" aria-label="Notifications">
      {claude && (
        <Card key={`claude-${claude.entity}-${claude.id}`} className="toast" role="status" onClose={dismissClaude}>
          <Bot size={16} aria-hidden="true" />
          <div className="notice-text">Claude changed a {claude.entity === "external" ? "record" : claude.entity}.</div>
          <button type="button" onClick={() => go("activity")}>See activity</button>
        </Card>
      )}
      {notices.map((n) => (
        <Card key={n.id} className={n.tone} stays={n.tone === "failed" && !n.silent} onClose={() => dismissNotice(n.id)}>
          {n.tone === "failed" ? <TriangleAlert size={16} aria-hidden="true" /> : <Check size={16} aria-hidden="true" />}
          <div className="notice-text">
            <b>{n.title}</b>
            {n.detail && <p>{n.detail}</p>}
            {n.link && (
              <button
                type="button"
                onClick={() => {
                  dismissNotice(n.id);
                  go(n.link!.page);
                }}
              >
                {n.link.label}
              </button>
            )}
          </div>
        </Card>
      ))}
    </section>
  );
}
