/* oxlint-disable jsx-a11y/no-noninteractive-tabindex, jsx-a11y/no-noninteractive-element-interactions -- a todo card is a focusable group (it holds a button) that Alt+arrows move. */
import { DndContext, DragOverlay, PointerSensor, useDraggable, useDroppable, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { Archive, Plus } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useAction, words } from "../action";
import { api, type Column, type Priority, type Project, type Todo } from "../api";
import { TodoDrawer } from "../components/TodoDrawer";
import { ActionButton, dndA11y, ErrorLine, Excerpt } from "../components/ui";
import { useData, useStore } from "../store";

const TODO_A11Y = dndA11y("The title opens it. Alt with Left or Right arrow moves it to the next column.");

/** The personal board: To do, Doing, Done. */
export function Todos() {
  const [title, setTitle] = useState("");
  const [notes, setNotes] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [due, setDue] = useState("");
  const [priority, setPriority] = useState<Priority>("med");
  const [project, setProject] = useState("");
  const [lifted, setLifted] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { data, error: loadError } = useData(() => api.get<{ columns: (Column & { todos: Todo[] })[] }>("/todos"), []);
  const { data: projects } = useData(() => api.get<Project[]>("/projects"), []);
  const names = new Map((projects ?? []).map((p) => [p.id, p.name]));
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }));
  const announce = useStore((s) => s.announce);
  const { busy, run } = useAction();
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

  /** A move: the card itself shows where it went, so only a failure needs more. */
  const act = (p: Promise<unknown>, said?: string) =>
    p.then(
      () => (setError(null), said && announce(said)),
      (e: unknown) => setError(words(e)),
    );

  const archive = (t: Todo) =>
    run(`archive-${t.id}`, () => api.post(`/todos/${t.id}/archive`, { confirm: true }), {
      done: () => ({ title: "Todo archived", detail: `${t.title}. Undo is in Activity.`, link: { label: "See activity", page: "activity" } }),
      failed: "The todo wasn't archived",
      onError: setError,
    });
  const opened = data?.columns.flatMap((c) => c.todos).find((t) => t.id === open);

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
        className="row todo-form"
        style={{ marginBottom: 16 }}
        onSubmit={(e) => {
          e.preventDefault();
          if (!title.trim()) return;
          // Priority and project stay as they were, for adding several alike.
          const said = title.trim();
          const details = notes.trim();
          void run("todo", () => api.post("/todos", { title: said, priority, ...(details ? { notes: details } : {}), ...(due ? { due } : {}), ...(project ? { project } : {}) }).then(() => (setTitle((now) => (now.trim() === said ? "" : now)), setNotes((now) => (now.trim() === details ? "" : now)), setDue(""))), {
            done: () => ({ title: "Todo added", detail: said }),
            failed: "The todo wasn't added",
            onError: setError,
          });
        }}
      >
        <input type="text" aria-label="New todo" placeholder="Something to do" value={title} onChange={(e) => setTitle(e.target.value)} />
        <select aria-label="Priority" value={priority} onChange={(e) => setPriority(e.target.value as Priority)}>
          <option value="high">High priority</option>
          <option value="med">Medium priority</option>
          <option value="low">Low priority</option>
        </select>
        <select aria-label="Project" value={project} onChange={(e) => setProject(e.target.value)}>
          <option value="">No project</option>
          {(projects ?? []).map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
        <input type="date" aria-label="Due date" value={due} onChange={(e) => setDue(e.target.value)} style={{ width: 160 }} />
        <ActionButton type="submit" className="primary" icon={Plus} busy={busy("todo")} busyText="Adding…">
          Add
        </ActionButton>
        <textarea aria-label="Description" placeholder="Description (optional)" rows={2} maxLength={5000} value={notes} onChange={(e) => setNotes(e.target.value)} />
      </form>
      <ErrorLine error={error ?? loadError} />
      {data && (
        <DndContext
          sensors={sensors}
          onDragStart={(e) => setLifted(String(e.active.id))}
          onDragCancel={() => setLifted(null)}
          onDragEnd={(e) => {
            setLifted(null);
            onDragEnd(e);
          }}
          accessibility={TODO_A11Y}
        >
          <div className="board" style={{ borderLeft: "1px solid var(--line)", borderTop: "1px solid var(--line)" }}>
            {data.columns.map((c) => (
              <TodoColumn
                key={c.id}
                c={c}
                today={today}
                names={names}
                onOpen={setOpen}
                archiving={(id) => busy(`archive-${id}`)}
                onArchive={(t) => void archive(t)}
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
          {/* The todo under the pointer is drawn in a fixed layer, so dragging it past
              Done can't widen the board and make it scroll away. */}
          <DragOverlay dropAnimation={null}>
            {lifted && (() => {
              const t = data.columns.flatMap((c) => c.todos).find((x) => x.id === lifted);
              return t ? (
                <div className="card dragging">
                  <TodoFace t={t} today={today} project={t.project_id ? names.get(t.project_id) : undefined} />
                </div>
              ) : null;
            })()}
          </DragOverlay>
        </DndContext>
      )}
      {opened && data && (
        <TodoDrawer
          key={opened.id}
          t={opened}
          columns={data.columns}
          projects={projects ?? []}
          archiving={busy(`archive-${opened.id}`)}
          onArchive={() => void archive(opened).then((r) => r.ok && setOpen(null))}
          onClose={() => setOpen(null)}
        />
      )}
    </div>
  );
}

function TodoColumn({ c, today, names, onOpen, archiving, onArchive, onStep }: { c: Column & { todos: Todo[] }; today: string; names: Map<string, string>; onOpen: (id: string) => void; archiving: (id: string) => boolean; onArchive: (t: Todo) => void; onStep: (id: string, dir: -1 | 1) => void }) {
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
          <TodoCard key={t.id} t={t} today={today} project={t.project_id ? names.get(t.project_id) : undefined} onOpen={() => onOpen(t.id)} archiving={archiving(t.id)} onArchive={() => onArchive(t)} onStep={(d) => onStep(t.id, d)} />
        ))}
      </div>
    </div>
  );
}

function TodoCard({ t, today, project, onOpen, archiving, onArchive, onStep }: { t: Todo; today: string; project?: string; onOpen: () => void; archiving: boolean; onArchive: () => void; onStep: (dir: -1 | 1) => void }) {
  const drag = useDraggable({ id: t.id });
  const drop = useDroppable({ id: t.id });
  const overdue = t.due && t.due < today;

  return (
    // A group, not a button: it holds the title and Archive buttons, and a button can't hold another.
    // It takes focus so the keyboard can move it (see the disable at the top of the file).
    <div
      ref={(n) => {
        drag.setNodeRef(n);
        drop.setNodeRef(n);
      }}
      className={`card${drag.isDragging ? " lifted" : ""}`}
      {...drag.listeners}
      {...drag.attributes}
      role="group"
      aria-roledescription="todo"
      tabIndex={0}
      data-todo={t.id}
      aria-label={[t.title, t.priority !== "med" && `${t.priority} priority`, project && `project ${project}`, t.due && (overdue ? `overdue, was due ${t.due}` : `due ${t.due}`)].filter(Boolean).join(", ")}
      onKeyDown={(e) => {
        if (e.altKey && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
          e.preventDefault();
          onStep(e.key === "ArrowLeft" ? -1 : 1);
        }
      }}
    >
      <div className="row" style={{ justifyContent: "space-between" }}>
        <button className="title card-open" onClick={onOpen}>
          {t.title}
        </button>
        <ActionButton className="icon ghost" icon={Archive} busy={archiving} aria-label={`Archive ${t.title}`} onPointerDown={(e) => e.stopPropagation()} onClick={onArchive} />
      </div>
      <Excerpt text={t.notes} />
      <TodoMeta t={t} today={today} project={project} />
    </div>
  );
}

/** A todo as the overlay draws it while dragging: no buttons, nothing to focus. */
function TodoFace({ t, today, project }: { t: Todo; today: string; project?: string }) {
  return (
    <>
      <span className="title">{t.title}</span>
      <Excerpt text={t.notes} />
      <TodoMeta t={t} today={today} project={project} />
    </>
  );
}

function TodoMeta({ t, today, project }: { t: Todo; today: string; project?: string }) {
  const overdue = t.due && t.due < today;
  if (t.priority === "med" && !project && !t.due) return null;
  return (
    <div className="meta">
      {t.priority === "high" && <span className="tag high">High</span>}
      {t.priority === "low" && <span className="tag">Low</span>}
      {project && <span className="tag">{project}</span>}
      {t.due && <span className={`tag${overdue ? " crit" : ""}`}>{overdue ? "Overdue · " : "Due "}{t.due}</span>}
    </div>
  );
}
