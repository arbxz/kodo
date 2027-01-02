import { Archive, Check, Link2, Loader, Lock, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { atLeast, useAction, words } from "../action";
import { api, type Board, type Repo, type Ticket } from "../api";
import { ActionButton, ErrorLine, useModal } from "./ui";

/** One ticket: every field editable, links, and Archive. Saves field by field. */
export function TicketDrawer({ ticketKey, board, repos, onClose }: { ticketKey: string; board: Board; repos: Repo[]; onClose: () => void }) {
  const [t, setT] = useState<Ticket | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [state, setState] = useState<"idle" | "saving" | "saved" | "failed">("idle");
  const latest = useRef(0);
  const { busy, run: act } = useAction();
  const [linkKind, setLinkKind] = useState("blocks");
  const [linkKey, setLinkKey] = useState("");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");

  useEffect(() => {
    api.get<Ticket>(`/tickets/${ticketKey}`).then((x) => {
      setT(x);
      setTitle(x.title);
      setBody(x.body);
    }, (e: Error) => setError(e.message));
  }, [ticketKey, board]);

  const ref = useRef<HTMLElement>(null);
  useModal(ref, onClose, t !== null);

  /**
   * Fields save on their own, several in a row, so the drawer says it in one
   * place by the ticket's key instead of a card for each.
   */
  async function run(fn: () => Promise<unknown>): Promise<boolean> {
    const mine = ++latest.current;
    setError(null);
    setState("saving");
    try {
      await atLeast(fn());
      if (mine === latest.current) setState("saved");
      return true;
    } catch (e) {
      setError(words(e));
      if (mine === latest.current) setState("failed");
      return false;
    }
  }
  const patch = (p: Record<string, unknown>) => run(() => api.patch(`/tickets/${ticketKey}`, p));

  if (!t) return null;
  const column = board.columns.find((c) => c.tickets.some((x) => x.key === t.key)) ?? board.columns.find((c) => c.id === t.column_id);

  return (
    <div className="drawer-wrap" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <aside className="drawer" role="dialog" aria-modal="true" aria-label={`Ticket ${t.key}: ${t.title}`} ref={ref} tabIndex={-1}>
        <div className="row" style={{ justifyContent: "space-between" }}>
          <span className="row">
            <span className="label">{t.key}</span>
            <span className="saving label" role="status">
              {state === "saving" && <><Loader size={12} className="spin" aria-hidden="true" /> Saving…</>}
              {state === "saved" && <><Check size={12} aria-hidden="true" /> Saved</>}
              {state === "failed" && <><X size={12} aria-hidden="true" /> Not saved</>}
            </span>
          </span>
          <button className="icon ghost" aria-label="Close ticket" onClick={onClose}>
            <X size={16} aria-hidden="true" />
          </button>
        </div>
        <label className="field">
          <span className="sr-only">Title</span>
          <input type="text" value={title} onChange={(e) => setTitle(e.target.value)} onBlur={() => title !== t.title && title.trim() && void patch({ title })} style={{ fontSize: 18, fontWeight: 700 }} />
        </label>
        <ErrorLine error={error} />
        {t.blocked_by.length > 0 && (
          <p className="row" style={{ fontSize: 13 }}>
            <Lock size={14} aria-hidden="true" /> Blocked by {t.blocked_by.join(", ")}
          </p>
        )}
        <div className="two">
          <label className="field">
            <span className="label">Column</span>
            <select value={column?.id ?? ""} onChange={(e) => void run(() => api.post(`/tickets/${t.key}/move`, { column: e.target.value }))}>
              {board.columns.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span className="label">Priority</span>
            <select value={t.priority} onChange={(e) => void patch({ priority: e.target.value })}>
              <option value="low">Low</option>
              <option value="med">Medium</option>
              <option value="high">High</option>
            </select>
          </label>
          <label className="field">
            <span className="label">Epic</span>
            <select value={t.epic_id ?? ""} onChange={(e) => void patch({ epic: e.target.value || null })}>
              <option value="">None</option>
              {board.epics.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.title}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span className="label">Repo</span>
            <select value={t.repo_id ?? ""} onChange={(e) => void patch({ repo: e.target.value || null })}>
              <option value="">Whole project</option>
              {repos.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span className="label">Package</span>
            <input type="text" defaultValue={t.package ?? ""} key={`p${t.package}`} disabled={!t.repo_id} placeholder={t.repo_id ? "@scope/name" : "Pick a repo first"} onBlur={(e) => e.target.value !== (t.package ?? "") && void patch({ package: e.target.value.trim() || null })} />
          </label>
          <label className="field">
            <span className="label">Branch</span>
            <input type="text" defaultValue={t.branch ?? ""} key={`b${t.branch}`} onBlur={(e) => e.target.value !== (t.branch ?? "") && void patch({ branch: e.target.value.trim() || null })} />
          </label>
        </div>
        <label className="row" style={{ fontSize: 13 }}>
          <input type="checkbox" checked={t.needs_you === 1} onChange={(e) => void patch({ needs_you: e.target.checked })} /> Needs you
        </label>
        <label className="field">
          <span className="label">Description (Markdown)</span>
          <textarea value={body} onChange={(e) => setBody(e.target.value)} onBlur={() => body !== t.body && void patch({ body })} />
        </label>
        <div className="stack">
          <span className="label">Links</span>
          {[...t.blocks.map((k) => ["Blocks", k]), ...t.blocked_by.map((k) => ["Blocked by", k]), ...t.relates.map((k) => ["Relates to", k])].map(([kind, k]) => (
            <div key={kind + k} className="row" style={{ justifyContent: "space-between", fontSize: 13 }}>
              <span>
                {kind} <b className="mono">{k}</b>
              </span>
              <button
                className="icon ghost"
                aria-label={`Remove link to ${k}`}
                onClick={() =>
                  void run(() =>
                    api.del("/links", kind === "Blocked by" ? { from: k, to: t.key, kind: "blocks" } : { from: t.key, to: k, kind: kind === "Blocks" ? "blocks" : "relates" }),
                  )
                }
              >
                <X size={14} aria-hidden="true" />
              </button>
            </div>
          ))}
          <form
            className="row"
            onSubmit={(e) => {
              e.preventDefault();
              const other = linkKey.trim().toUpperCase();
              if (!other) return;
              void act("link", () => api.post("/links", linkKind === "blocked-by" ? { from: other, to: t.key, kind: "blocks" } : { from: t.key, to: other, kind: linkKind }).then(() => setLinkKey("")), {
                done: () => ({ title: `${t.key} linked to ${other}` }),
                failed: "The link wasn't added",
                onError: setError,
              });
            }}
          >
            <select aria-label="Link kind" value={linkKind} onChange={(e) => setLinkKind(e.target.value)} style={{ width: 130 }}>
              <option value="blocks">Blocks</option>
              <option value="blocked-by">Blocked by</option>
              <option value="relates">Relates to</option>
            </select>
            <input type="text" aria-label="Ticket key" placeholder="KEY-12" value={linkKey} onChange={(e) => setLinkKey(e.target.value)} />
            <ActionButton type="submit" icon={Link2} busy={busy("link")} aria-label="Add link" />
          </form>
        </div>
        <div className="row" style={{ marginTop: "auto", justifyContent: "space-between" }}>
          <span className="dim" style={{ fontSize: 12 }}>
            Created {new Date(t.created_at).toLocaleDateString()}
          </span>
          <ActionButton
            icon={Archive}
            busy={busy("archive")}
            busyText="Archiving…"
            onClick={() =>
              void act("archive", () => api.post(`/tickets/${t.key}/archive`, { confirm: true }), {
                done: () => ({ title: `${t.key} archived`, detail: "Undo is in Activity.", link: { label: "See activity", page: "activity" } }),
                failed: `${t.key} wasn't archived`,
                onError: setError,
              }).then((r) => r.ok && onClose())
            }
          >
            Archive
          </ActionButton>
        </div>
      </aside>
    </div>
  );
}
