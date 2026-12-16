import { DndContext, PointerSensor, useDraggable, useDroppable, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { ArrowLeft, FolderPlus, Lock, Plus, RefreshCw, ShieldCheck, Trash2 } from "lucide-react";
import { useState } from "react";
import { api, type Board as BoardData, type Repo, type RepoStatus, type SecurityRow, type Ticket } from "../api";
import { AddProject } from "../components/AddProject";
import { TicketDrawer } from "../components/TicketDrawer";
import { ago, Ci, ErrorLine, Mark, Severity } from "../components/ui";
import { useData, useStore, type Tab } from "../store";

const TABS: [Tab, string][] = [
  ["board", "Board"],
  ["code", "Code"],
  ["security", "Security"],
  ["epics", "Epics"],
  ["repos", "Repos"],
];

export function ProjectView() {
  const { projectId, tab, setTab, go } = useStore();
  const { data, error } = useData(
    async () => api.get<{ id: string; name: string; prefix: string; repos: Repo[] }>(`/projects/${projectId}`),
    [projectId],
  );
  if (!projectId) return null;
  return (
    <div className="project">
      <nav className="side" aria-label="Project">
        <button onClick={() => go("projects")} style={{ borderTop: 0 }}>
          <ArrowLeft size={14} aria-hidden="true" /> All projects
        </button>
        <h2 style={{ paddingTop: 12 }}>
          <Mark /> {data?.name ?? "…"}
        </h2>
        {TABS.map(([id, label], i) => (
          <button key={id} aria-current={tab === id ? "page" : undefined} onClick={() => setTab(id)}>
            <span className="label">{String(i + 1).padStart(2, "0")}</span> {label}
          </button>
        ))}
      </nav>
      <section className="content">
        <p className="project-title" aria-hidden="true">{data?.name}</p>
        <ErrorLine error={error} />
        {data && tab === "board" && <Board projectId={projectId} repos={data.repos} />}
        {data && tab === "code" && <Code projectId={projectId} />}
        {data && tab === "security" && <Security projectId={projectId} />}
        {data && tab === "epics" && <Epics projectId={projectId} />}
        {data && tab === "repos" && <Repos project={data} />}
      </section>
    </div>
  );
}

// ---------- board ----------

function Board({ projectId, repos }: { projectId: string; repos: Repo[] }) {
  const [epic, setEpic] = useState("");
  const [priority, setPriority] = useState("");
  const [repo, setRepo] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const q = new URLSearchParams(Object.entries({ epic, priority, repo }).filter(([, v]) => v)).toString();
  const { data, error: loadError } = useData(() => api.get<BoardData>(`/projects/${projectId}/board${q ? `?${q}` : ""}`), [projectId, q]);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }));

  /** The keyboard path for a drag: Alt+Left/Right moves a focused card one column. */
  async function step(t: Ticket, dir: -1 | 1) {
    if (!data) return;
    const i = data.columns.findIndex((c) => c.tickets.some((x) => x.key === t.key));
    const to = data.columns[i + dir];
    if (!to) return;
    setError(null);
    try {
      await api.post(`/tickets/${t.key}/move`, { column: to.id });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  async function onDragEnd(e: DragEndEvent) {
    if (!e.over || !data) return;
    const key = String(e.active.id);
    const over = String(e.over.id);
    const target = over.startsWith("col:")
      ? { column: over.slice(4) }
      : { column: data.columns.find((c) => c.tickets.some((t) => t.key === over))!.id, before: over };
    if (target.column && "before" in target && target.before === key) return;
    setError(null);
    try {
      await api.post(`/tickets/${key}/move`, target);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  async function create(column: string) {
    if (!title.trim()) return setAdding(null);
    try {
      await api.post("/tickets", { project: projectId, title: title.trim(), column, ...(repo ? { repo } : {}), ...(epic ? { epic } : {}) });
      setTitle("");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  return (
    <>
      <div className="board-bar">
        <span className="label">Filter</span>
        <select aria-label="Epic" value={epic} onChange={(e) => setEpic(e.target.value)}>
          <option value="">All epics</option>
          {data?.epics.map((x) => (
            <option key={x.id} value={x.id}>
              {x.title}
            </option>
          ))}
        </select>
        <select aria-label="Priority" value={priority} onChange={(e) => setPriority(e.target.value)}>
          <option value="">Any priority</option>
          <option value="high">High</option>
          <option value="med">Medium</option>
          <option value="low">Low</option>
        </select>
        <select aria-label="Repo" value={repo} onChange={(e) => setRepo(e.target.value)}>
          <option value="">All repos</option>
          {repos.map((r) => (
            <option key={r.id} value={r.id}>
              {r.name}
            </option>
          ))}
        </select>
        <span className="dim" style={{ fontSize: 12, marginLeft: "auto" }}>
          Drag a card, or focus it and press Alt+← / Alt+→. Enter opens it.
        </span>
      </div>
      <ErrorLine error={error ?? loadError} />
      {data && (
        <DndContext sensors={sensors} onDragEnd={(e) => void onDragEnd(e)}>
          <div className="board">
            {data.columns.map((c) => (
              <Column key={c.id} id={c.id} name={c.name} count={c.tickets.length}>
                {c.tickets.map((t) => (
                  <Card key={t.key} t={t} repos={repos} epics={data.epics} selected={open === t.key} onOpen={() => setOpen(t.key)} onStep={(d) => void step(t, d)} />
                ))}
                {adding === c.id ? (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      void create(c.id);
                    }}
                  >
                    <input
                      type="text"
                      autoFocus
                      aria-label={`New ticket in ${c.name}`}
                      placeholder="Title, then Enter"
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      onBlur={() => !title && setAdding(null)}
                      onKeyDown={(e) => e.key === "Escape" && setAdding(null)}
                    />
                  </form>
                ) : (
                  <button className="add-card ghost" onClick={() => setAdding(c.id)}>
                    <Plus size={14} aria-hidden="true" /> Ticket
                  </button>
                )}
              </Column>
            ))}
          </div>
        </DndContext>
      )}
      {open && data && <TicketDrawer ticketKey={open} board={data} repos={repos} onClose={() => setOpen(null)} />}
    </>
  );
}

function Column({ id, name, count, children }: { id: string; name: string; count: number; children: React.ReactNode }) {
  const { setNodeRef, isOver } = useDroppable({ id: `col:${id}` });
  return (
    <div className="col" role="group" aria-label={name}>
      <div className="col-head">
        <span className="label" style={{ color: "var(--text)" }}>
          {name}
        </span>
        <span className="label">{count}</span>
      </div>
      <div ref={setNodeRef} className={`col-body${isOver ? " over" : ""}`}>
        {children}
      </div>
    </div>
  );
}

function Card({ t, repos, epics, selected, onOpen, onStep }: { t: Ticket; repos: Repo[]; epics: BoardData["epics"]; selected: boolean; onOpen: () => void; onStep: (dir: -1 | 1) => void }) {
  const drag = useDraggable({ id: t.key });
  const drop = useDroppable({ id: t.key });
  const style = drag.transform ? { transform: `translate(${drag.transform.x}px, ${drag.transform.y}px)`, zIndex: 5 } : undefined;
  const repo = repos.find((r) => r.id === t.repo_id);
  const epic = epics.find((e) => e.id === t.epic_id);
  return (
    <div
      ref={(n) => {
        drag.setNodeRef(n);
        drop.setNodeRef(n);
      }}
      className={`card${t.is_blocked ? " blocked" : ""}${selected ? " selected" : ""}${drag.isDragging ? " dragging" : ""}`}
      style={style}
      {...drag.listeners}
      {...drag.attributes}
      aria-label={`${t.key} ${t.title}`}
      onClick={onOpen}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onOpen();
        } else if (e.altKey && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
          e.preventDefault();
          onStep(e.key === "ArrowLeft" ? -1 : 1);
        }
      }}
    >
      <div className="row" style={{ justifyContent: "space-between" }}>
        <span className="key">{t.key}</span>
        <span className="row" style={{ gap: 4 }}>
          {t.needs_you === 1 && <span className="tag needs">Needs you</span>}
          {t.priority === "high" && <span className="tag high">High</span>}
        </span>
      </div>
      <span className="title">{t.title}</span>
      {(t.is_blocked || repo || epic) && (
        <div className="meta">
          {t.is_blocked && (
            <span className="tag">
              <Lock size={11} aria-hidden="true" /> Blocked by {t.blocked_by.join(", ")}
            </span>
          )}
          {repo && <span className="tag">{t.package ? `${repo.name} › ${t.package}` : repo.name}</span>}
          {epic && <span className="tag">{epic.title}</span>}
        </div>
      )}
    </div>
  );
}

// ---------- code ----------

function Code({ projectId }: { projectId: string }) {
  const [fetching, setFetching] = useState(false);
  const { data, error } = useData(() => api.get<RepoStatus[]>(`/projects/${projectId}/code${fetching ? "?fetch=1" : ""}`).finally(() => setFetching(false)), [projectId, fetching]);
  return (
    <div className="section">
      <div className="row" style={{ justifyContent: "space-between" }}>
        <h3>
          <Mark /> Repositories
        </h3>
        <button onClick={() => setFetching(true)} disabled={fetching}>
          <RefreshCw size={14} className={fetching ? "spin" : ""} aria-hidden="true" /> Fetch
        </button>
      </div>
      <ErrorLine error={error} />
      {!data && <p className="dim">Reading git…</p>}
      {data && (
        <div className="table-wrap">
<table>
          <thead>
            <tr>
              <th>Repo</th>
              <th>Branch</th>
              <th>Changed</th>
              <th>Ahead / behind</th>
              <th>Stashes</th>
              <th>Last tag</th>
              <th>CI</th>
            </tr>
          </thead>
          <tbody>
            {data.map((r) => (
              <tr key={r.repo.id}>
                <td>
                  <b>{r.repo.name}</b>
                </td>
                <td className="num">{r.git?.branch ?? (r.git?.detached ? "detached" : "—")}</td>
                <td className="num">{r.git ? `${r.git.changed} + ${r.git.untracked} new` : "—"}</td>
                <td className="num">{r.git ? (r.git.upstream ? `↑${r.git.ahead} ↓${r.git.behind}` : "no upstream") : "—"}</td>
                <td className="num">{r.git?.stashes ?? "—"}</td>
                <td className="num">{r.git?.lastTag ?? "—"}</td>
                <td>
                  <Ci ci={r.ci} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
</div>
      )}
      {data?.map((r) => (
        <div key={r.repo.id} className="stack">
          <h3>
            {r.repo.name} <span className="label">recent commits · authors never shown</span>
          </h3>
          <ul className="commits">
            {r.commits.map((c) => (
              <li key={c.sha}>
                <span className="mono dim">{c.sha}</span>
                <span>{c.subject}</span>
                <span className="dim">{ago(c.date)}</span>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

// ---------- security ----------

function Security({ projectId }: { projectId: string }) {
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { data, error: loadError } = useData(() => api.get<SecurityRow[]>(`/projects/${projectId}/security`), [projectId]);
  async function audit() {
    setRunning(true);
    setError(null);
    try {
      for (const r of data ?? []) await api.post(`/repos/${r.repo.id}/audit`);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setRunning(false);
    }
  }
  return (
    <div className="section">
      <div className="row" style={{ justifyContent: "space-between" }}>
        <h3>
          <Mark /> Dependency advisories
        </h3>
        <button className="primary" onClick={() => void audit()} disabled={running}>
          <ShieldCheck size={14} className={running ? "spin" : ""} aria-hidden="true" /> {running ? "Auditing…" : "Run audit"}
        </button>
      </div>
      <ErrorLine error={error ?? loadError} />
      {data?.map((r) => (
        <div key={r.repo.id} className="stack">
          <h3>
            {r.repo.name}{" "}
            <span className="label">
              {r.audit ? `audited ${ago(r.audit.at)}` : "never audited"}
              {r.repo.projects && r.repo.projects.length > 1 ? " · shared repo" : ""}
            </span>
          </h3>
          {r.audit?.error && <p className="error">Last audit failed: {r.audit.error.replace(/\.+$/, "")}. Showing the results before it.</p>}
          {r.advisories.length === 0 ? (
            <p className="dim">{r.audit ? "No advisories." : "Run an audit to check this repo's dependencies."}</p>
          ) : (
            <div className="table-wrap">
<table>
              <thead>
                <tr>
                  <th>Severity</th>
                  <th>Package</th>
                  <th>Advisory</th>
                  <th>Fix</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {r.advisories.map((a) => (
                  <tr key={a.package + a.title}>
                    <td>
                      <Severity level={a.severity} />
                    </td>
                    <td className="num">{a.package}</td>
                    <td>{a.url ? <a href={a.url} target="_blank" rel="noreferrer">{a.title || "Advisory"}</a> : a.title}</td>
                    <td>{a.fix === "available" ? "Patch available" : a.fix === "major" ? "Needs a major" : "No fix yet"}</td>
                    <td>{a.is_new && <span className="tag new">New</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
</div>
          )}
        </div>
      ))}
    </div>
  );
}

// ---------- epics ----------

function Epics({ projectId }: { projectId: string }) {
  const [title, setTitle] = useState("");
  const [error, setError] = useState<string | null>(null);
  const { data } = useData(() => api.get<BoardData>(`/projects/${projectId}/board`), [projectId]);
  const count = (id: string) => data?.columns.flatMap((c) => c.tickets).filter((t) => t.epic_id === id).length ?? 0;
  return (
    <div className="section">
      <h3>
        <Mark /> Epics
      </h3>
      <form
        className="row"
        onSubmit={(e) => {
          e.preventDefault();
          if (!title.trim()) return;
          api.post("/epics", { project: projectId, title: title.trim() }).then(() => setTitle(""), (err: Error) => setError(err.message));
        }}
      >
        <input type="text" aria-label="New epic" placeholder="New epic" value={title} onChange={(e) => setTitle(e.target.value)} />
        <button type="submit">
          <Plus size={14} aria-hidden="true" /> Add
        </button>
      </form>
      <ErrorLine error={error} />
      <ul className="list">
        {data?.epics.map((e) => (
          <li key={e.id}>
            <span>
              <b>{e.title}</b> <span className="dim">· {count(e.id)} tickets</span>
            </span>
            <button onClick={() => void api.patch(`/epics/${e.id}`, { status: e.status === "done" ? "open" : "done" })}>{e.status === "done" ? "Reopen" : "Mark done"}</button>
          </li>
        ))}
      </ul>
    </div>
  );
}

// ---------- repos ----------

function Repos({ project }: { project: { id: string; name: string; repos: Repo[] } }) {
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="section">
      <div className="row" style={{ justifyContent: "space-between" }}>
        <h3>
          <Mark /> Repos in {project.name}
        </h3>
        <button onClick={() => setAdding(true)}>
          <FolderPlus size={14} aria-hidden="true" /> Add repos
        </button>
      </div>
      <ErrorLine error={error} />
      <ul className="list">
        {project.repos.map((r) => (
          <li key={r.id}>
            <span>
              <b>{r.name}</b>{" "}
              <span className="mono dim" style={{ fontSize: 12 }}>
                {r.path}
              </span>
              {r.projects && r.projects.length > 1 && <span className="dim"> · also in {r.projects.filter((p) => p.id !== project.id).map((p) => p.name).join(", ")}</span>}
            </span>
            <button
              className="icon"
              aria-label={`Remove ${r.name} from ${project.name}`}
              onClick={() => api.del(`/projects/${project.id}/repos/${r.id}`).catch((e: Error) => setError(e.message))}
            >
              <Trash2 size={14} />
            </button>
          </li>
        ))}
      </ul>
      {adding && <AddProject project={project} onClose={() => setAdding(false)} />}
    </div>
  );
}
