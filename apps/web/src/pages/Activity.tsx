import { Bot, Undo2, User } from "lucide-react";
import { useState } from "react";
import { useAction } from "../action";
import { api, type Activity as Entry } from "../api";
import { Connection } from "../components/Connection";
import { ActionButton, ago, ErrorLine } from "../components/ui";
import { useData } from "../store";

const FIELD: Record<string, string> = { column_id: "column", epic_id: "epic", repo_id: "repo", needs_you: "needs you" };

/** A body change that only appended a ticket note (add_ticket_note); matches addedNote in packages/core/src/kodo.ts. */
export function isNoteAdded(before: unknown, after: unknown): boolean {
  if (typeof before !== "string" || typeof after !== "string") return false;
  const old = before.trimEnd();
  return after.startsWith(old) && /^(?:(?:\n\n)?## Notes)?\n- \d{4}-\d\d-\d\d \d\d:\d\d: [^\n]+$/.test(after.slice(old.length));
}

function describe(a: Entry): string {
  const after = (a.after ?? {}) as Record<string, unknown>;
  const before = (a.before ?? {}) as Record<string, unknown>;
  const name = String(after.title ?? before.title ?? after.name ?? before.name ?? after.text ?? before.text ?? "").slice(0, 80);
  if (a.entity === "link") return a.after ? "Linked tickets" : "Removed a link";
  if (!a.before) return `Created ${a.entity}${name ? ` "${name}"` : ""}`;
  if (after.archived_at && !before.archived_at) return `Archived ${a.entity}${name ? ` "${name}"` : ""}`;
  if (before.archived_at && !after.archived_at) return `Restored ${a.entity}${name ? ` "${name}"` : ""}`;
  const changed = Object.keys(after)
    .filter((k) => JSON.stringify(after[k]) !== JSON.stringify(before[k]) && !["position", "closed_at"].includes(k))
    .map((k) => FIELD[k] ?? k.replace(/_/g, " "));
  if (changed.length === 1 && changed[0] === "column") return `Moved ${a.entity}${name ? ` "${name}"` : ""}`;
  if (a.entity === "ticket" && changed.length === 1 && changed[0] === "body" && isNoteAdded(before.body, after.body)) return `Added a note to ticket${name ? ` "${name}"` : ""}`;
  return `Changed ${a.entity}${name ? ` "${name}"` : ""}${changed.length ? `: ${changed.join(", ")}` : ""}`;
}

/** Who is connected over MCP and what they call, then every change, yours and Claude's, with undo. */
export function Activity() {
  const { busy, run } = useAction();
  const [error, setError] = useState<string | null>(null);
  const { data, error: loadError } = useData(() => api.get<Entry[]>("/activity?limit=100"), []);
  return (
    <div className="page">
      <div className="page-head">
        <h1>Activity</h1>
      </div>
      <Connection />
      <h2 className="group-head">Changes</h2>
      <ErrorLine error={error ?? loadError} />
      <ul className="list">
        {data?.map((a) => (
          <li key={a.id}>
            <span className="row" style={{ gap: 10 }}>
              {a.source === "claude" ? <Bot size={16} aria-label="Claude" /> : <User size={16} aria-label="You" />}
              <span>
                <b>{a.source === "claude" ? "Claude" : "You"}</b> · {describe(a)}
                {a.undone_at && <span className="dim"> · undone</span>}
              </span>
            </span>
            <span className="row">
              <span className="label">{ago(a.at)}</span>
              {!a.undone_at && (a.before !== null || (a.after as Record<string, unknown> | null)?.archived_at !== undefined) && (
                <ActionButton
                  icon={Undo2}
                  busy={busy(`undo-${a.id}`)}
                  busyText="Undoing…"
                  onClick={() => void run(`undo-${a.id}`, () => api.post(`/activity/${a.id}/undo`), { done: () => ({ title: "Undone", detail: describe(a) }), failed: "That couldn't be undone", onError: setError })}
                >
                  Undo
                </ActionButton>
              )}
            </span>
          </li>
        ))}
      </ul>
      {data?.length === 0 && <p className="dim">No changes yet.</p>}
    </div>
  );
}
