import { Archive, Link2, Lock, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { api, type Board, type Repo, type Ticket } from "../api";
import { ErrorLine, useModal } from "./ui";

/** One ticket: every field editable, links, and Archive. Saves field by field. */
export function TicketDrawer({ ticketKey, board, repos, onClose }: { ticketKey: string; board: Board; repos: Repo[]; onClose: () => void }) {
  const [t, setT] = useState<Ticket | null>(null);
  const [error, setError] = useState<string | null>(null);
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

  async function run(fn: () => Promise<unknown>) {
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }
  const patch = (p: Record<string, unknown>) => run(() => api.patch(`/tickets/${ticketKey}`, p));

  const saveTitle = () => t && title !== t.title && title.trim() && void patch({ title });
  const saveBody = () => t && body !== t.body && void patch({ body });
  // Escape and a click outside close without a blur, so what was typed is saved here too.
  const close = () => {
    saveTitle();
    saveBody();
    onClose();
  };
  useModal(ref, close, t !== null);

  if (!t) return null;
  const column = board.columns.find((c) => c.tickets.some((x) => x.key === t.key)) ?? board.columns.find((c) => c.id === t.column_id);

  return (
    <div className="drawer-wrap" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <aside className="drawer" role="dialog" aria-modal="true" aria-label={`Ticket ${t.key}: ${t.title}`} ref={ref} tabIndex={-1}>
        <div className="row" style={{ justifyContent: "space-between" }}>
          <span className="label">{t.key}</span>
          <button className="icon ghost" aria-label="Close ticket" onClick={close}>
            <X size={16} aria-hidden="true" />
          </button>
        </div>
        <label className="field">
          <span className="sr-only">Title</span>
          <input type="text" value={title} onChange={(e) => setTitle(e.target.value)} onBlur={saveTitle} style={{ fontSize: 18, fontWeight: 700 }} />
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
          <textarea value={body} onChange={(e) => setBody(e.target.value)} onBlur={saveBody} />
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
              void run(async () => {
                await api.post("/links", linkKind === "blocked-by" ? { from: other, to: t.key, kind: "blocks" } : { from: t.key, to: other, kind: linkKind });
                setLinkKey("");
              });
            }}
          >
            <select aria-label="Link kind" value={linkKind} onChange={(e) => setLinkKind(e.target.value)} style={{ width: 130 }}>
              <option value="blocks">Blocks</option>
              <option value="blocked-by">Blocked by</option>
              <option value="relates">Relates to</option>
            </select>
            <input type="text" aria-label="Ticket key" placeholder="KEY-12" value={linkKey} onChange={(e) => setLinkKey(e.target.value)} />
            <button type="submit" aria-label="Add link">
              <Link2 size={14} aria-hidden="true" />
            </button>
          </form>
        </div>
        <div className="row" style={{ marginTop: "auto", justifyContent: "space-between" }}>
          <span className="dim" style={{ fontSize: 12 }}>
            Created {new Date(t.created_at).toLocaleDateString()}
          </span>
          <button
            onClick={() =>
              void run(async () => {
                await api.post(`/tickets/${t.key}/archive`, { confirm: true });
                onClose();
              })
            }
          >
            <Archive size={14} aria-hidden="true" /> Archive
          </button>
        </div>
      </aside>
    </div>
  );
}
