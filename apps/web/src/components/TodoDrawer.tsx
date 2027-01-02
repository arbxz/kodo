import { Archive, X } from "lucide-react";
import { useRef } from "react";
import { useSaving } from "../action";
import { api, type Column, type Project, type Todo } from "../api";
import { ActionButton, ErrorLine, Saving, useDraft, useModal } from "./ui";

/** One todo: every field editable, with room for details. Saves field by field, like the ticket drawer. */
export function TodoDrawer({ t, columns, projects, archiving, onArchive, onClose }: { t: Todo; columns: Column[]; projects: Project[]; archiving: boolean; onArchive: () => void; onClose: () => void }) {
  const { state, error, save } = useSaving("The todo");
  const patch = (p: Record<string, unknown>) => void save(() => api.patch(`/todos/${t.id}`, p));
  const title = useDraft(t.title, (v) => {
    if (v.trim()) patch({ title: v.trim() });
  });
  const notes = useDraft(t.notes, (v) => patch({ notes: v }));

  // Escape and a click outside close without a blur, so what was typed is saved here too.
  const close = () => {
    title.save();
    notes.save();
    onClose();
  };
  const ref = useRef<HTMLElement>(null);
  useModal(ref, close);

  return (
    <div className="drawer-wrap" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <aside className="drawer" role="dialog" aria-modal="true" aria-label={`Todo: ${t.title}`} ref={ref} tabIndex={-1}>
        <div className="row" style={{ justifyContent: "space-between" }}>
          <span className="row">
            <span className="label">Todo</span>
            <Saving state={state} />
          </span>
          <button className="icon ghost" aria-label="Close todo" onClick={close}>
            <X size={16} aria-hidden="true" />
          </button>
        </div>
        <label className="field">
          <span className="sr-only">Title</span>
          <input type="text" maxLength={200} value={title.value} onChange={(e) => title.set(e.target.value)} onBlur={title.save} style={{ fontSize: 18, fontWeight: 700 }} />
        </label>
        <ErrorLine error={error} />
        <div className="two">
          <label className="field">
            <span className="label">Column</span>
            <select value={t.column_id} onChange={(e) => patch({ column: e.target.value })}>
              {columns.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span className="label">Priority</span>
            <select value={t.priority} onChange={(e) => patch({ priority: e.target.value })}>
              <option value="low">Low</option>
              <option value="med">Medium</option>
              <option value="high">High</option>
            </select>
          </label>
          <label className="field">
            <span className="label">Project</span>
            <select value={t.project_id ?? ""} onChange={(e) => patch({ project: e.target.value || null })}>
              <option value="">No project</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span className="label">Due</span>
            <input type="date" defaultValue={t.due ?? ""} key={`d${t.due}`} onBlur={(e) => e.target.value !== (t.due ?? "") && patch({ due: e.target.value || null })} />
          </label>
        </div>
        <label className="field">
          <span className="label">Description</span>
          <textarea rows={16} maxLength={5000} value={notes.value} onChange={(e) => notes.set(e.target.value)} onBlur={notes.save} />
        </label>
        <div className="row" style={{ marginTop: "auto", justifyContent: "flex-end" }}>
          <ActionButton icon={Archive} busy={archiving} busyText="Archiving…" onClick={onArchive}>
            Archive
          </ActionButton>
        </div>
      </aside>
    </div>
  );
}
