import { Pin, Plus, RefreshCw } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { DndContext, DragOverlay, PointerSensor, useDraggable, useDroppable, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { words } from "../action";
import { api, type Project, type SiteHealth, type TopTicket } from "../api";
import { AddProject } from "../components/AddProject";
import { ActionButton, ago, CATEGORIES, dndA11y, ErrorLine, Mark, Score } from "../components/ui";
import { useData, useStore } from "../store";

interface Row extends Project {
  repos: number;
  repoIds: string[];
  open: number;
  blocked: number;
}

/** What one repo's check found. A shared repo is checked once and counts for every project it is in. */
export interface RepoCheck {
  behind: number;
  ahead: number;
  changed: number;
  ciFailing: boolean;
  errors: number;
}

const OK: RepoCheck = { behind: 0, ahead: 0, changed: 0, ciFailing: false, errors: 0 };
/** Repos checked at once: each runs git fetch, gh and a package audit. */
const PARALLEL = 3;

/** The core fetches, reads CI and audits, and keeps the result for the card (the daily check does the same). */
const checkRepo = (id: string) => api.post<RepoCheck>(`/repos/${id}/check`, {});

/** Wait (up to five minutes) for a site's run already in progress to finish. */
async function untilIdle(projectId: string, siteId: string): Promise<void> {
  for (let i = 0; i < 150; i++) {
    await new Promise((r) => setTimeout(r, 2000));
    const list = await api.get<{ id: string; running: boolean }[]>(`/projects/${projectId}/sites`).catch(() => []);
    if (!list.find((x) => x.id === siteId)?.running) return;
  }
}

/** One line for a card once its repos are checked. */
export function summary(checks: RepoCheck[]): string {
  const sum = (f: (c: RepoCheck) => number) => checks.reduce((n, c) => n + f(c), 0);
  const parts = [
    sum((c) => c.behind) && `${sum((c) => c.behind)} behind`,
    sum((c) => c.ahead) && `${sum((c) => c.ahead)} to push`,
    sum((c) => c.changed) && `${sum((c) => c.changed)} uncommitted`,
    sum((c) => Number(c.ciFailing)) && "CI failing",
    sum((c) => c.errors) && `${sum((c) => c.errors)} couldn't be read`,
  ].filter(Boolean);
  return parts.length ? parts.join(" · ") : "All clear";
}

/** The home grid: one cell per project, "needs you" first. */
export function Projects() {
  const go = useStore((s) => s.go);
  const { announce, notify } = useStore();
  const [adding, setAdding] = useState(false);
  const [checks, setChecks] = useState<Record<string, RepoCheck | "running">>({});
  const [checking, setChecking] = useState(false);
  const { data, error, reload } = useData(async () => {
    const list = await api.get<Project[]>("/projects");
    const rows = await Promise.all(
      list.map(async (p) => {
        const [full, board] = await Promise.all([
          api.get<{ repos: { id: string }[] }>(`/projects/${p.id}`),
          api.get<{ columns: { tickets: { is_blocked?: boolean }[] }[] }>(`/projects/${p.id}/board`),
        ]);
        const open = board.columns.slice(0, -1).flatMap((c) => c.tickets);
        return { ...p, repos: full.repos.length, repoIds: full.repos.map((r) => r.id), open: open.length, blocked: open.filter((t) => t.is_blocked).length };
      }),
    );
    // The core's order: pinned first, then the order dragged here.
    return rows;
  }, []);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }));
  const [lifted, setLifted] = useState<string | null>(null);
  // A moved card is drawn again after the reload; focus follows it there.
  const refocus = useRef<string | null>(null);
  useEffect(() => {
    if (!refocus.current) return;
    const el = document.querySelector<HTMLElement>(`[data-project="${refocus.current}"] .cell-link`);
    if (el) {
      el.focus();
      refocus.current = null;
    }
  }, [data]);

  async function move(p: Row, body: { before?: string; after?: string; favorite?: boolean }, said: string) {
    try {
      // One call, so pinning by dragging is one undo step.
      await api.post(`/projects/${p.id}/move`, { ...body, ...(body.favorite !== undefined && Boolean(p.favorite) === body.favorite ? { favorite: undefined } : {}) });
      announce(said);
      reload();
    } catch (e) {
      notify({ key: "move", tone: "failed", title: `${p.name} wasn't moved`, detail: words(e) });
    }
  }

  /** Alt+arrows: one place earlier or later among the projects of its group. */
  async function step(rows: Row[], p: Row, dir: -1 | 1) {
    const group = rows.filter((x) => x.favorite === p.favorite);
    const i = group.findIndex((x) => x.id === p.id);
    const other = group[i + dir];
    const where = p.favorite ? "pinned projects" : "projects";
    if (!other) return announce(`${p.name} is already ${dir < 0 ? "first" : "last"} of the ${where}.`);
    refocus.current = p.id;
    await move(p, dir < 0 ? { before: other.id } : { after: other.id }, `${p.name} moved to position ${i + 1 + dir} of ${group.length} ${where}.`);
  }

  async function onDragEnd(rows: Row[], e: DragEndEvent) {
    if (!e.over) return;
    const p = rows.find((x) => x.id === String(e.active.id));
    const over = String(e.over.id);
    if (!p || over === p.id) return;
    if (over.startsWith("group:")) {
      const pinned = over === "group:pinned";
      return move(p, { favorite: pinned }, `${p.name} moved to the end of the ${pinned ? "pinned " : ""}projects${Boolean(p.favorite) !== pinned ? (pinned ? ", and pinned" : ", and unpinned") : ""}.`);
    }
    const target = rows.find((x) => x.id === over);
    if (!target) return;
    const pinned = Boolean(target.favorite);
    // Within a group, a card dropped on a later one goes after it, on an earlier one before it.
    const group = rows.filter((x) => Boolean(x.favorite) === pinned);
    const later = Boolean(p.favorite) === pinned && group.indexOf(p) < group.indexOf(target);
    await move(p, { favorite: pinned, ...(later ? { after: target.id } : { before: target.id }) }, `${p.name} moved ${later ? "after" : "before"} ${target.name}${Boolean(p.favorite) !== pinned ? (pinned ? ", and pinned" : ", and unpinned") : ""}.`);
  }

  async function pin(p: Row) {
    const on = !p.favorite;
    try {
      await api.patch(`/projects/${p.id}`, { favorite: on });
      announce(on ? `${p.name} pinned: it's listed first, with its top tickets.` : `${p.name} unpinned.`);
      reload();
    } catch (e) {
      notify({ key: "pin", tone: "failed", title: `The pin on ${p.name} wasn't changed`, detail: words(e) });
    }
  }

  async function checkAll(rows: Row[]) {
    const ids = [...new Set(rows.flatMap((r) => r.repoIds))];
    setChecking(true);
    const sites = rows.reduce((n, r) => n + (r.health?.sites ?? 0), 0);
    announce(`Checking ${ids.length} repo${ids.length === 1 ? "" : "s"}${sites ? ` and ${sites} site${sites === 1 ? "" : "s"}` : ""}.`);
    setChecks(Object.fromEntries(ids.map((id) => [id, "running" as const])));
    const queue = [...ids];
    let unread = 0;
    await Promise.all(
      Array.from({ length: Math.min(PARALLEL, ids.length) }, async () => {
        for (let id = queue.shift(); id; id = queue.shift()) {
          const result = await checkRepo(id).catch(() => ({ ...OK, errors: 1 }));
          if (result.errors) unread++;
          setChecks((c) => ({ ...c, [id]: result }));
        }
      }),
    );
    // Lighthouse runs one site at a time in the core, so these queue there.
    for (const r of rows.filter((x) => x.health?.sites)) {
      const list = await api.get<{ id: string; running: boolean }[]>(`/projects/${r.id}/sites`).catch(() => []);
      for (const site of list) {
        // The daily check may already be running this site: wait for that run rather than ask for a second.
        if (site.running) await untilIdle(r.id, site.id);
        else await api.post(`/sites/${site.id}/run`).catch(() => undefined);
      }
    }
    setChecking(false);
    reload();
    const what = `${ids.length} repo${ids.length === 1 ? "" : "s"}${sites ? ` and ${sites} site${sites === 1 ? "" : "s"}` : ""}`;
    if (unread) notify({ key: "checks", tone: "failed", title: "Some checks didn't finish", detail: `${unread} of ${what} couldn't be checked. The project cards say which.` });
    else notify({ key: "checks", tone: "done", title: "Checks finished", detail: `${what}.` });
  }

  function cardCheck(p: Row): { text: string; running: boolean } | null {
    const mine = p.repoIds.map((id) => checks[id]).filter((c) => c !== undefined);
    if (!p.repoIds.length) return null;
    // Nothing run in this visit: show the last stored check (the daily one, or an earlier Run checks).
    if (!mine.length) return p.check ? { text: `${summary([p.check])} · checked ${ago(p.check.at)}`, running: false } : null;
    const done = mine.filter((c): c is RepoCheck => c !== "running");
    if (done.length < p.repoIds.length) return { text: `Checking ${done.length}/${p.repoIds.length} repo${p.repoIds.length === 1 ? "" : "s"}`, running: true };
    return { text: summary(done), running: false };
  }

  return (
    <div className="page">
      <div className="page-head">
        <h1>Projects</h1>
        <div className="row">
          {data && data.some((p) => p.repoIds.length) && (
            <ActionButton icon={RefreshCw} busy={checking} busyText="Checking…" onClick={() => void checkAll(data)} title="Fetch, read CI and audit dependencies in every repo, then run Lighthouse on every site. Kodo also runs these every day at 09:00.">
              Run checks
            </ActionButton>
          )}
          <button className="primary" onClick={() => setAdding(true)}>
            <Plus size={14} aria-hidden="true" /> Add project
          </button>
        </div>
      </div>
      <ErrorLine error={error} />
      {data && data.length > 1 && (
        <p id="project-move-hint" className="dim hint">
          Drag a card to reorder, or focus its name and press Alt with an arrow key. Pin a project to keep it in the top row.
        </p>
      )}
      {data && data.length === 0 && (
        <div className="empty">
          <p>No projects yet. Add a folder and Kodo will find the repos in it.</p>
          <button className="primary" onClick={() => setAdding(true)}>
            Add project
          </button>
        </div>
      )}
      {data && data.length > 0 && (
        <DndContext
          sensors={sensors}
          onDragStart={(e) => setLifted(String(e.active.id))}
          onDragCancel={() => setLifted(null)}
          onDragEnd={(e) => {
            setLifted(null);
            void onDragEnd(data, e);
          }}
          accessibility={GRID_A11Y}
        >
          {GROUPS.map((g) => {
            const rows = data.filter((p) => Boolean(p.favorite) === g.pinned);
            // With nothing pinned there is one plain grid, no headings.
            if (!data.some((p) => p.favorite) && g.pinned) return null;
            const headed = data.some((p) => p.favorite);
            return (
              <section key={g.id} className="group" aria-labelledby={headed ? `group-${g.id}` : undefined} aria-label={headed ? undefined : "Projects"}>
                {headed && (
                  <h2 id={`group-${g.id}`} className="group-head">
                    {g.name} <span className="dim">{rows.length}</span>
                  </h2>
                )}
                <GroupGrid id={g.id} empty={g.pinned ? "" : "Every project is pinned. Drag one here to unpin it."}>
                  {rows.map((p) => (
                    <ProjectCard
                      key={p.id}
                      p={p}
                      check={cardCheck(p)}
                      level={headed ? 3 : 2}
                      onOpen={() => go("project", p.id)}
                      onPin={() => void pin(p)}
                      onStep={(dir) => void step(data, p, dir)}
                    />
                  ))}
                </GroupGrid>
              </section>
            );
          })}
          {/* The card under the pointer is drawn in a fixed layer, so the grid never grows under it. */}
          <DragOverlay dropAnimation={null}>
            {lifted && (() => {
              const p = data.find((x) => x.id === lifted);
              return p ? (
                <div className={`cell lifted-copy${p.favorite ? " pinned" : ""}`}>
                  <span className="name">
                    <Mark /> {p.name}
                  </span>
                  <span className="label">
                    {p.prefix} · {p.repos} repo{p.repos === 1 ? "" : "s"}
                  </span>
                </div>
              ) : null;
            })()}
          </DragOverlay>
        </DndContext>
      )}
      {adding && <AddProject onClose={() => setAdding(false)} />}
    </div>
  );
}


const GROUPS = [
  { id: "pinned", name: "Pinned", pinned: true },
  { id: "rest", name: "Other projects", pinned: false },
] as const;

const GRID_A11Y = dndA11y("Alt with an arrow key moves it one place; drag it into the other group to pin or unpin it.");

function GroupGrid({ id, empty, children }: { id: string; empty: string; children: React.ReactNode[] }) {
  const { setNodeRef, isOver } = useDroppable({ id: `group:${id}` });
  return (
    <div ref={setNodeRef} className={`grid${isOver ? " over" : ""}`}>
      {children}
      {children.length === 0 && empty && <p className="dim grid-empty">{empty}</p>}
    </div>
  );
}

const STEP_KEYS: Record<string, -1 | 1> = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 };

function ProjectCard({ p, check, level, onOpen, onPin, onStep }: { p: Row; check: { text: string; running: boolean } | null; level: 2 | 3; onOpen: () => void; onPin: () => void; onStep: (dir: -1 | 1) => void }) {
  const drag = useDraggable({ id: p.id });
  const drop = useDroppable({ id: p.id });
  const Heading = level === 2 ? "h2" : "h3";
  return (
    <article
      ref={(n) => {
        drag.setNodeRef(n);
        drop.setNodeRef(n);
      }}
      className={`cell${p.favorite ? " pinned" : ""}${drag.isDragging ? " lifted" : ""}${drop.isOver && !drag.isDragging ? " drop" : ""}`}
      data-project={p.id}
      {...drag.listeners}
    >
      <div className="row" style={{ justifyContent: "space-between", width: "100%" }}>
        <Heading className="name" title={p.name}>
          <Mark />
          {/* The name is the link; its ::after stretches over the whole cell, so the cell clicks through. */}
          <button
            className="cell-link"
            onClick={onOpen}
            aria-describedby="project-move-hint"
            onKeyDown={(e) => {
              if (e.altKey && STEP_KEYS[e.key]) {
                e.preventDefault();
                onStep(STEP_KEYS[e.key]);
              }
            }}
          >
            <span className="clamp">{p.name}</span>
          </button>
        </Heading>
        <span className="row" style={{ gap: 6, flex: "none" }}>
          {p.needs_you && <span className="tag needs">Needs you</span>}
          <button
            className={`icon ghost pin${p.favorite ? " on" : ""}`}
            aria-pressed={p.favorite === 1}
            aria-label={`Pin ${p.name}`}
            title={p.favorite ? "Pinned: listed first, with its top tickets" : "Pin: list it first, with its top tickets"}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={onPin}
          >
            <Pin size={16} aria-hidden="true" fill={p.favorite ? "currentColor" : "none"} />
          </button>
        </span>
      </div>
      <span className="label">
        {p.prefix} · {p.repos} repo{p.repos === 1 ? "" : "s"} · {p.last_opened_at ? `opened ${ago(p.last_opened_at)}` : "never opened"}
      </span>
      <div className="stats">
        <span className="stat">
          <b>{p.open}</b>
          <span className="label">Open</span>
        </span>
        <span className="stat">
          <b>{p.blocked}</b>
          <span className="label">Blocked</span>
        </span>
        <span className="stat">
          <b>{p.advisories.critical + p.advisories.high}</b>
          <span className="label">Crit + high</span>
        </span>
      </div>
      <div className="notes">
        {p.needs_you && (
          <span className="dim" style={{ fontSize: 12 }}>
            {[
              p.advisories.critical && `${p.advisories.critical} critical`,
              p.advisories.high && `${p.advisories.high} high`,
              p.tickets.length && `flagged: ${p.tickets.join(", ")}`,
            ]
              .filter(Boolean)
              .join(" · ")}
          </span>
        )}
        {check && (
          <span className={`check${check.running ? " running" : check.text === "All clear" ? " clear" : " found"}`}>
            {check.running && <RefreshCw size={12} aria-hidden="true" className="spin" />} {check.text}
          </span>
        )}
      </div>
      {p.favorite ? <TopTickets tickets={p.top ?? []} /> : <span className="top-empty" aria-hidden="true" />}
      <HealthSlot health={p.health} />
    </article>
  );
}

/** A pinned project's three most pressing open tickets. */
export function TopTickets({ tickets }: { tickets: TopTicket[] }) {
  if (!tickets.length) return <span className="top label">No open tickets</span>;
  return (
    <div className="top">
      <span className="label">Top tickets</span>
      <ol>
        {tickets.map((t) => (
          <li key={t.id}>
            <span className="key">{t.key}</span>
            <span className="clamp title">{t.title}</span>
            <span className={`tag${t.priority === "high" ? " high" : ""}`}>{t.priority === "med" ? "Med" : t.priority === "high" ? "High" : "Low"}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}

/** The card's site health: the lowest score per category across the project's sites. */
export function HealthSlot({ health }: { health: SiteHealth | undefined }) {
  if (!health || health.sites === 0) return <span className="slot label">Site health: no sites yet</span>;
  if (!health.scores) {
    return <span className="slot label">{health.failed ? "Site health: last run failed" : `Site health: ${health.sites} site${health.sites === 1 ? "" : "s"}, not run yet`}</span>;
  }
  const scores = health.scores;
  const notes = [
    health.scored > 1 && `lowest of ${health.scored} sites`,
    health.drops > 0 && `${health.drops} drop${health.drops === 1 ? "" : "s"}`,
    health.failed > 0 && `${health.failed} failed`,
  ].filter(Boolean);
  return (
    <div className="slot health">
      <div className="scores compact">
        {CATEGORIES.map((c) => (
          <Score key={c} category={c} score={scores[c]} compact />
        ))}
      </div>
      {notes.length > 0 && <span className={`label${health.drops || health.failed ? " warn" : ""}`}>{notes.join(" · ")}</span>}
    </div>
  );
}
