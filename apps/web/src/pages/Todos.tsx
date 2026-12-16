/* oxlint-disable jsx-a11y/no-noninteractive-tabindex, jsx-a11y/no-noninteractive-element-interactions -- a todo card is a focusable group (it holds a button) that Alt+arrows move. */
import { DndContext, PointerSensor, useDraggable, useDroppable, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { Archive, Plus } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { api, type Column, type Todo } from "../api";
import { dndA11y, ErrorLine } from "../components/ui";
import { useData, useStore } from "../store";

const TODO_A11Y = dndA11y("Alt with Left or Right arrow moves it to the next column.");

/** The personal board: To do, Doing, Done. */
export function Todos() {
  const [title, setTitle] = useState("");
  const [due, setDue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const { data, error: loadError } = useData(() => api.get<{ columns: (Column & { todos: Todo[] })[] }>("/todos"), []);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }));
  const announce = useStore((s) => s.announce);
  // Read once per visit: whether a due date has passed doesn't need to tick.
  const [today] = useState(() => new Date().toISOString().slice(0, 10));

  // A moved todo is drawn again in its new column; focus follows it there.
  const refocus = useRef<string | null>(null);
  useEffect(() => {
    const el = refocus.current && document.querySelector<HTMLElement>(`[data-todo="${refocus.current}"]`);
    if (el) {
      el.focus();
      refocus.current = null;
    }
  }, [data]);

  const act = (p: Promise<unknown>, said?: string) =>
    p.then(
      () => said && announce(said),
      (e: Error) => setError(e.message),
    );

  function onDragEnd(e: DragEndEvent) {
    if (!e.over) return;
    const over = String(e.over.id);
    const id = String(e.active.id);
    if (over.startsWith("col:")) void act(api.patch(`/todos/${id}`, { column: over.slice(4) }));
    else if (over !== id) {
      const col = data?.columns.find((c) => c.todos.some((t) => t.id === over));
      if (col) void act(api.patch(`/todos/${id}`, { column: col.id, before: over }));
    }
  }

  return (
    <div className="page" style={{ display: "flex", flexDirection: "column" }}>
      <div className="page-head">
        <h1>Todos</h1>
      </div>
      <form
        className="row"
        style={{ marginBottom: 16 }}
        onSubmit={(e) => {
          e.preventDefault();
          if (!title.trim()) return;
          void act(api.post("/todos", { title: title.trim(), ...(due ? { due } : {}) }).then(() => (setTitle(""), setDue(""))));
        }}
      >
        <input type="text" aria-label="New todo" placeholder="Something to do" value={title} onChange={(e) => setTitle(e.target.value)} />
        <input type="date" aria-label="Due date" value={due} onChange={(e) => setDue(e.target.value)} style={{ width: 160 }} />
        <button type="submit" className="primary">
          <Plus size={14} aria-hidden="true" /> Add
        </button>
      </form>
      <ErrorLine error={error ?? loadError} />
      {data && (
        <DndContext sensors={sensors} onDragEnd={onDragEnd} accessibility={TODO_A11Y}>
          <div className="board" style={{ borderLeft: "1px solid var(--line)", borderTop: "1px solid var(--line)" }}>
            {data.columns.map((c) => (
              <TodoColumn
                key={c.id}
                c={c}
                today={today}
                onArchive={(id) => void act(api.post(`/todos/${id}/archive`, { confirm: true }))}
                onStep={(id, dir) => {
                  const i = data.columns.findIndex((x) => x.id === c.id);
                  const to = data.columns[i + dir];
                  const title = data.columns[i].todos.find((t) => t.id === id)?.title ?? "Todo";
                  if (to) void act(api.patch(`/todos/${id}`, { column: to.id }), `${title} moved to ${to.name}.`).then(() => (refocus.current = id));
                  else announce(`${title} is already in the ${dir < 0 ? "first" : "last"} column.`);
                }}
              />
            ))}
          </div>
        </DndContext>
      )}
    </div>
  );
}

function TodoColumn({ c, today, onArchive, onStep }: { c: Column & { todos: Todo[] }; today: string; onArchive: (id: string) => void; onStep: (id: string, dir: -1 | 1) => void }) {
  const { setNodeRef, isOver } = useDroppable({ id: `col:${c.id}` });
  return (
    <div className="col" role="group" aria-label={c.name}>
      <div className="col-head">
        <span className="label" style={{ color: "var(--text)" }}>
          {c.name}
        </span>
        <span className="label">{c.todos.length}</span>
      </div>
      <div ref={setNodeRef} className={`col-body${isOver ? " over" : ""}`}>
        {c.todos.map((t) => (
          <TodoCard key={t.id} t={t} today={today} onArchive={() => onArchive(t.id)} onStep={(d) => onStep(t.id, d)} />
        ))}
      </div>
    </div>
  );
}

function TodoCard({ t, today, onArchive, onStep }: { t: Todo; today: string; onArchive: () => void; onStep: (dir: -1 | 1) => void }) {
  const drag = useDraggable({ id: t.id });
  const drop = useDroppable({ id: t.id });
  const overdue = t.due && t.due < today;
  return (
    // A group, not a button: it holds the Archive button, and a button can't hold another.
    // It takes focus so the keyboard can move it (see the disable at the top of the file).
    <div
      ref={(n) => {
        drag.setNodeRef(n);
        drop.setNodeRef(n);
      }}
      className={`card${drag.isDragging ? " dragging" : ""}`}
      style={drag.transform ? { transform: `translate(${drag.transform.x}px, ${drag.transform.y}px)`, zIndex: 5 } : undefined}
      {...drag.listeners}
      {...drag.attributes}
      role="group"
      aria-roledescription="todo"
      tabIndex={0}
      data-todo={t.id}
      aria-label={[t.title, t.due && (overdue ? `overdue, was due ${t.due}` : `due ${t.due}`)].filter(Boolean).join(", ")}
      onKeyDown={(e) => {
        if (e.altKey && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
          e.preventDefault();
          onStep(e.key === "ArrowLeft" ? -1 : 1);
        }
      }}
    >
      <div className="row" style={{ justifyContent: "space-between" }}>
        <span className="title">{t.title}</span>
        <button className="icon ghost" aria-label={`Archive ${t.title}`} onPointerDown={(e) => e.stopPropagation()} onClick={onArchive}>
          <Archive size={14} aria-hidden="true" />
        </button>
      </div>
      {t.due && <span className={`tag${overdue ? " crit" : ""}`}>{overdue ? "Overdue · " : "Due "}{t.due}</span>}
    </div>
  );
}
