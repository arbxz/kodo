import { DndContext, DragOverlay, PointerSensor, useDraggable, useDroppable, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { ArrowLeft, ClipboardCopy, FolderPlus, Loader, Lock, Plus, RefreshCw, ShieldCheck, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useAction } from "../action";
import { api, type Board as BoardData, type Repo, type RepoStatus, type SecurityRow, type Ticket } from "../api";
import { AddProject } from "../components/AddProject";
import { TicketDrawer } from "../components/TicketDrawer";
import { ActionButton, ago, Ci, dndA11y, ErrorLine, Excerpt, Mark, Scroller, Severity } from "../components/ui";
import { useData, useStore, type Tab } from "../store";
import { SiteHealth } from "./SiteHealth";

const TABS: [Tab, string][] = [
  ["board", "Board"],
  ["code", "Code"],
  ["security", "Security"],
  ["health", "Site health"],
  ["epics", "Epics"],
  ["repos", "Repos"],
];

export function ProjectView() {
  const { projectId, tab, setTab, go } = useStore();
  const { data, error } = useData(
    async () => api.get<{ id: string; name: string; prefix: string; repos: Repo[] }>(`/projects/${projectId}`),
    [projectId],
  );
  // "Last opened" on the dashboard. View state: not undone, not in the activity log.
  useEffect(() => {
    if (projectId) void api.post(`/projects/${projectId}/opened`).catch(() => undefined);
  }, [projectId]);
  if (!projectId) return null;
  return (
    <div className="project">
      <nav className="side" aria-label="Project">
        <button onClick={() => go("projects")} style={{ borderTop: 0 }}>
          <ArrowLeft size={14} aria-hidden="true" /> All projects
        </button>
        <h1 style={{ paddingTop: 12 }}>
          <Mark /> {data?.name ?? "…"}
        </h1>
        {TABS.map(([id, label], i) => (
          <button key={id} aria-current={tab === id ? "page" : undefined} onClick={() => setTab(id)}>
            <span className="label">{String(i + 1).padStart(2, "0")}</span> {label}
          </button>
        ))}
        <CopyBrief projectId={projectId} />
      </nav>
      <section className="content">
        <p className="project-title" aria-hidden="true">{data?.name}</p>
        <ErrorLine error={error} />
        {data && tab === "board" && <Board projectId={projectId} repos={data.repos} />}
        {data && tab === "code" && <Code projectId={projectId} />}
        {data && tab === "security" && <Security projectId={projectId} />}
        {data && tab === "health" && <SiteHealth projectId={projectId} />}
        {data && tab === "epics" && <Epics projectId={projectId} />}
        {data && tab === "repos" && <Repos project={data} />}
      </section>
    </div>
  );
}

/**
 * Kodo's handoff brief for this project, as Markdown on the clipboard: what
 * another AI tool, or a new session, needs to carry on the work.
 */
function CopyBrief({ projectId }: { projectId: string }) {
  const { busy, run } = useAction();
  const copy = () =>
    run(
      "brief",
      async () => {
        const { markdown } = await api.get<{ markdown: string }>(`/projects/${projectId}/brief`);
        await navigator.clipboard.writeText(markdown);
      },
      { done: () => ({ title: "Brief copied", detail: "Paste it into any AI tool to give it this project's context." }), failed: "The brief couldn't be copied" },
    );
  return (
    <ActionButton className="copy-brief" icon={ClipboardCopy} busy={busy("brief")} busyText="Copying…" onClick={() => void copy()} title="Copy this project's state as Markdown, for another AI tool or a new session">
      Copy brief for AI
    </ActionButton>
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
  const [lifted, setLifted] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const q = new URLSearchParams(Object.entries({ epic, priority, repo }).filter(([, v]) => v)).toString();
  const { data, error: loadError } = useData(() => api.get<BoardData>(`/projects/${projectId}/board${q ? `?${q}` : ""}`), [projectId, q]);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }));
  const announce = useStore((s) => s.announce);
  const { busy, run } = useAction();

  async function move(key: string, target: { column: string; before?: string; after?: string }, said: string) {
    setError(null);
    try {
      await api.post(`/tickets/${key}/move`, target);
      announce(said);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      announce(`${key} was not moved.`);
    }
  }

  /**
   * The keyboard path for a drag. Alt+Left/Right moves a focused card to the
   * next column, Alt+Up/Down moves it within its column. Focus stays on it.
   */
  async function step(t: Ticket, dir: "left" | "right" | "up" | "down") {
    if (!data) return;
    const i = data.columns.findIndex((c) => c.tickets.some((x) => x.key === t.key));
    const col = data.columns[i];
    if (dir === "left" || dir === "right") {
      const to = data.columns[i + (dir === "left" ? -1 : 1)];
      if (!to) return announce(`${t.key} is already in the ${dir === "left" ? "first" : "last"} column.`);
      await move(t.key, { column: to.id }, `${t.key} moved to ${to.name}.`);
    } else {
      const j = col.tickets.findIndex((x) => x.key === t.key);
      const other = col.tickets[j + (dir === "up" ? -1 : 1)];
      if (!other) return announce(`${t.key} is already ${dir === "up" ? "first" : "last"} in ${col.name}.`);
      await move(t.key, dir === "up" ? { column: col.id, before: other.key } : { column: col.id, after: other.key }, `${t.key} moved to position ${j + (dir === "up" ? 0 : 2)} of ${col.tickets.length} in ${col.name}.`);
    }
    refocus.current = t.key;
  }

  // A moved card is drawn again when the board reloads, maybe in another column; focus follows it there.
  const refocus = useRef<string | null>(null);
  useEffect(() => {
    if (!refocus.current) return;
    const el = document.querySelector<HTMLElement>(`[data-key="${refocus.current}"]`);
    if (el) {
      el.focus();
      refocus.current = null;
    }
  }, [data]);

  async function onDragEnd(e: DragEndEvent) {
    if (!e.over || !data) return;
    const key = String(e.active.id);
    const over = String(e.over.id);
    const target = over.startsWith("col:")
      ? { column: over.slice(4) }
      : { column: data.columns.find((c) => c.tickets.some((t) => t.key === over))!.id, before: over };
    if (target.column && "before" in target && target.before === key) return;
    const name = data.columns.find((c) => c.id === target.column)?.name ?? "its column";
    await move(key, target, `${key} moved to ${name}.`);
  }

  async function create(column: string) {
    const said = title.trim();
    if (!said) return setAdding(null);
    await run("ticket", () => api.post<Ticket>("/tickets", { project: projectId, title: said, column, ...(repo ? { repo } : {}), ...(epic ? { epic } : {}) }).then((t) => (setTitle((now) => (now.trim() === said ? "" : now)), t)), {
      done: (t) => ({ title: `${t.key} added`, detail: said }),
      failed: "The ticket wasn't added",
      onError: setError,
    });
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
          Drag a card, or focus it and press Alt with the arrow keys. Enter opens it.
        </span>
      </div>
      <ErrorLine error={error ?? loadError} />
      {data && (
        <DndContext
          sensors={sensors}
          onDragStart={(e) => setLifted(String(e.active.id))}
          onDragCancel={() => setLifted(null)}
          onDragEnd={(e) => {
            setLifted(null);
            void onDragEnd(e);
          }}
          accessibility={BOARD_A11Y}
        >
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
                    {busy("ticket") && (
                      <span className="saving label">
                        <Loader size={12} className="spin" aria-hidden="true" /> Adding…
                      </span>
                    )}
                  </form>
                ) : (
                  <button className="add-card ghost" onClick={() => setAdding(c.id)}>
                    <Plus size={14} aria-hidden="true" /> Ticket
                  </button>
                )}
              </Column>
            ))}
          </div>
          {/* The card under the pointer is drawn in a fixed layer, so dragging it past the
              last column can't widen the board and make it scroll away. */}
          <DragOverlay dropAnimation={null}>
            {lifted && (() => {
              const t = data.columns.flatMap((c) => c.tickets).find((x) => x.key === lifted);
              return t ? (
                <div className={`card dragging${t.is_blocked ? " blocked" : ""}`}>
                  <CardFace t={t} repos={repos} epics={data.epics} />
                </div>
              ) : null;
            })()}
          </DragOverlay>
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

const BOARD_A11Y = dndA11y("Press Enter to open. Alt with Left or Right arrow moves it to the next column; Alt with Up or Down arrow moves it within the column.");

const ARROWS: Record<string, "left" | "right" | "up" | "down"> = { ArrowLeft: "left", ArrowRight: "right", ArrowUp: "up", ArrowDown: "down" };

function Card({ t, repos, epics, selected, onOpen, onStep }: { t: Ticket; repos: Repo[]; epics: BoardData["epics"]; selected: boolean; onOpen: () => void; onStep: (dir: "left" | "right" | "up" | "down") => void }) {
  const drag = useDraggable({ id: t.key });
  const drop = useDroppable({ id: t.key });
  return (
    <div
      ref={(n) => {
        drag.setNodeRef(n);
        drop.setNodeRef(n);
      }}
      className={`card${t.is_blocked ? " blocked" : ""}${selected ? " selected" : ""}${drag.isDragging ? " lifted" : ""}`}
      {...drag.listeners}
      {...drag.attributes}
      role="button"
      tabIndex={0}
      data-key={t.key}
      onClick={onOpen}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onOpen();
        } else if (e.altKey && ARROWS[e.key]) {
          e.preventDefault();
          onStep(ARROWS[e.key]);
        }
      }}
    >
      <CardFace t={t} repos={repos} epics={epics} />
    </div>
  );
}

/** What a ticket card shows; drawn in the column and again under the pointer while dragging. */
function CardFace({ t, repos, epics }: { t: Ticket; repos: Repo[]; epics: BoardData["epics"] }) {
  const repo = repos.find((r) => r.id === t.repo_id);
  const epic = epics.find((e) => e.id === t.epic_id);
  return (
    <>
      <div className="row" style={{ justifyContent: "space-between" }}>
        <span className="key">{t.key}</span>
        <span className="row" style={{ gap: 4 }}>
          {t.needs_you === 1 && <span className="tag needs">Needs you</span>}
          {t.priority === "high" && <span className="tag high">High</span>}
        </span>
      </div>
      <span className="title">{t.title}</span>
      <Excerpt text={t.body} />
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
    </>
  );
}

// ---------- code ----------

function Code({ projectId }: { projectId: string }) {
  const { busy, run } = useAction();
  const { data, error, reload } = useData(() => api.get<RepoStatus[]>(`/projects/${projectId}/code`), [projectId]);
  const fetchAll = () =>
    run(
      "fetch",
      async () => {
        const list = await api.get<RepoStatus[]>(`/projects/${projectId}/code?fetch=1`);
        // What did arrive shows even when another repo's remote couldn't be reached.
        reload();
        // A repo with no remote has nothing to fetch, so its error isn't news.
        const unread = list.filter((r) => !r.git || (r.git.error && r.git.repo)).map((r) => r.repo.name);
        if (unread.length) throw new Error(`Couldn't fetch ${unread.join(", ")}.`);
        return list.length;
      },
      { done: (n) => ({ title: "Fetch finished", detail: `${n} repo${n === 1 ? "" : "s"} read again.` }), failed: "The fetch didn't finish" },
    );
  return (
    <div className="section">
      <div className="row" style={{ justifyContent: "space-between" }}>
        <h3>
          <Mark /> Repositories
        </h3>
        <ActionButton icon={RefreshCw} busy={busy("fetch")} busyText="Fetching…" onClick={() => void fetchAll()}>
          Fetch
        </ActionButton>
      </div>
      <ErrorLine error={error} />
      {!data && <p className="dim">Reading git…</p>}
      {data && (
        <Scroller label="Repositories">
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
</Scroller>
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
  const { busy, run } = useAction();
  const [error, setError] = useState<string | null>(null);
  const { data, error: loadError } = useData(() => api.get<SecurityRow[]>(`/projects/${projectId}/security`), [projectId]);
  const running = busy("audit");
  const audit = () =>
    run(
      "audit",
      async () => {
        // An audit that couldn't run (no lockfile, say) is stored with its error, not thrown.
        const unread: string[] = [];
        for (const r of data ?? []) if ((await api.post<{ error: string | null }>(`/repos/${r.repo.id}/audit`)).error) unread.push(r.repo.name);
        if (unread.length) throw new Error(`Couldn't audit ${unread.join(", ")}. The reason is under each repo.`);
        return data?.length ?? 0;
      },
      { done: (n) => ({ title: "Audit finished", detail: `${n} repo${n === 1 ? "" : "s"} checked.` }), failed: "The audit didn't finish", onError: setError },
    );
  return (
    <div className="section">
      <div className="row" style={{ justifyContent: "space-between" }}>
        <h3>
          <Mark /> Dependency advisories
        </h3>
        <ActionButton className="primary" icon={ShieldCheck} busy={running} busyText="Auditing…" onClick={() => void audit()}>
          Run audit
        </ActionButton>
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
            <Scroller label={`Advisories in ${r.repo.name}`}>
<table>
              <thead>
                <tr>
                  <th>Severity</th>
                  <th>Package</th>
                  <th>Advisory</th>
                  <th>Fix</th>
                  <th>
                    <span className="sr-only">Link</span>
                  </th>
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
</Scroller>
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
  const { busy, run } = useAction();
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
          const said = title.trim();
          if (!said) return;
          void run("epic", () => api.post("/epics", { project: projectId, title: said }).then(() => setTitle((now) => (now.trim() === said ? "" : now))), {
            done: () => ({ title: "Epic added", detail: said }),
            failed: "The epic wasn't added",
            onError: setError,
          });
        }}
      >
        <input type="text" aria-label="New epic" placeholder="New epic" value={title} onChange={(e) => setTitle(e.target.value)} />
        <ActionButton type="submit" icon={Plus} busy={busy("epic")} busyText="Adding…">
          Add
        </ActionButton>
      </form>
      <ErrorLine error={error} />
      <ul className="list">
        {data?.epics.map((e) => (
          <li key={e.id}>
            <span>
              <b>{e.title}</b> <span className="dim">· {count(e.id)} tickets</span>
            </span>
            <ActionButton
              busy={busy(`epic-${e.id}`)}
              busyText="Saving…"
              onClick={() =>
                void run(`epic-${e.id}`, () => api.patch(`/epics/${e.id}`, { status: e.status === "done" ? "open" : "done" }), {
                  done: () => ({ title: e.status === "done" ? "Epic reopened" : "Epic marked done", detail: e.title }),
                  failed: "The epic wasn't changed",
                  onError: setError,
                })
              }
            >
              {e.status === "done" ? "Reopen" : "Mark done"}
            </ActionButton>
          </li>
        ))}
      </ul>
    </div>
  );
}

// ---------- repos ----------

function Repos({ project }: { project: { id: string; name: string; repos: Repo[] } }) {
  const [adding, setAdding] = useState(false);
  const { busy, run } = useAction();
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
            <ActionButton
              className="icon"
              icon={Trash2}
              busy={busy(`remove-${r.id}`)}
              aria-label={`Remove ${r.name} from ${project.name}`}
              onClick={() =>
                void run(`remove-${r.id}`, () => api.del(`/projects/${project.id}/repos/${r.id}`), {
                  done: () => ({ title: `${r.name} removed from ${project.name}`, detail: "The folder on disk wasn't touched." }),
                  failed: `${r.name} wasn't removed`,
                  onError: setError,
                })
              }
            />
          </li>
        ))}
      </ul>
      {adding && <AddProject project={project} onClose={() => setAdding(false)} />}
    </div>
  );
}
