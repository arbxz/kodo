import { Pin, Plus, RefreshCw } from "lucide-react";
import { useState } from "react";
import { api, type Project, type SiteHealth, type TopTicket } from "../api";
import { AddProject } from "../components/AddProject";
import { ago, CATEGORIES, ErrorLine, Mark, Score } from "../components/ui";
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
  const announce = useStore((s) => s.announce);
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
    // Pinned first, then "needs you", then by name.
    return rows.sort((a, b) => b.favorite - a.favorite || Number(b.needs_you) - Number(a.needs_you) || a.name.localeCompare(b.name));
  }, []);

  async function pin(p: Row) {
    const on = !p.favorite;
    try {
      await api.patch(`/projects/${p.id}`, { favorite: on });
      announce(on ? `${p.name} pinned: it's listed first, with its top tickets.` : `${p.name} unpinned.`);
      reload();
    } catch (e) {
      announce(`Couldn't change the pin: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  async function checkAll(rows: Row[]) {
    const ids = [...new Set(rows.flatMap((r) => r.repoIds))];
    setChecking(true);
    const sites = rows.reduce((n, r) => n + (r.health?.sites ?? 0), 0);
    announce(`Checking ${ids.length} repo${ids.length === 1 ? "" : "s"}${sites ? ` and ${sites} site${sites === 1 ? "" : "s"}` : ""}.`);
    setChecks(Object.fromEntries(ids.map((id) => [id, "running" as const])));
    const queue = [...ids];
    await Promise.all(
      Array.from({ length: Math.min(PARALLEL, ids.length) }, async () => {
        for (let id = queue.shift(); id; id = queue.shift()) {
          const result = await checkRepo(id).catch(() => ({ ...OK, errors: 1 }));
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
    announce(`Checks finished for ${ids.length} repo${ids.length === 1 ? "" : "s"}${sites ? ` and ${sites} site${sites === 1 ? "" : "s"}` : ""}.`);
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
            <button onClick={() => checkAll(data)} disabled={checking} title="Fetch, read CI and audit dependencies in every repo, then run Lighthouse on every site. Kodo also runs these every day at 09:00.">
              <RefreshCw size={14} aria-hidden="true" className={checking ? "spin" : undefined} /> {checking ? "Checking…" : "Run checks"}
            </button>
          )}
          <button className="primary" onClick={() => setAdding(true)}>
            <Plus size={14} aria-hidden="true" /> Add project
          </button>
        </div>
      </div>
      <ErrorLine error={error} />
      {data && data.length === 0 && (
        <div className="empty">
          <p>No projects yet. Add a folder and Kodo will find the repos in it.</p>
          <button className="primary" onClick={() => setAdding(true)}>
            Add project
          </button>
        </div>
      )}
      {data && data.length > 0 && (
        <div className="grid">
          {data.map((p) => (
            <article key={p.id} className={`cell${p.favorite ? " pinned" : ""}`}>
              <div className="row" style={{ justifyContent: "space-between", width: "100%" }}>
                <h2 title={p.name}>
                  <Mark />
                  {/* The name is the link; its ::after stretches over the whole cell, so the cell clicks through. */}
                  <button className="cell-link" onClick={() => go("project", p.id)}>
                    <span className="clamp">{p.name}</span>
                  </button>
                </h2>
                <span className="row" style={{ gap: 6, flex: "none" }}>
                  {p.needs_you && <span className="tag needs">Needs you</span>}
                  <button
                    className={`icon ghost pin${p.favorite ? " on" : ""}`}
                    aria-pressed={p.favorite === 1}
                    aria-label={`Pin ${p.name}`}
                    title={p.favorite ? "Pinned: listed first, with its top tickets" : "Pin: list it first, with its top tickets"}
                    onClick={() => void pin(p)}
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
                {(() => {
                  const c = cardCheck(p);
                  return c ? (
                    <span className={`check${c.running ? " running" : c.text === "All clear" ? " clear" : " found"}`}>
                      {c.running && <RefreshCw size={12} aria-hidden="true" className="spin" />} {c.text}
                    </span>
                  ) : null;
                })()}
              </div>
              {p.favorite ? <TopTickets tickets={p.top ?? []} /> : <span className="top-empty" aria-hidden="true" />}
              <HealthSlot health={p.health} />
            </article>
          ))}
        </div>
      )}
      {adding && <AddProject onClose={() => setAdding(false)} />}
    </div>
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
