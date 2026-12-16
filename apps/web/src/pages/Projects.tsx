import { Plus, RefreshCw } from "lucide-react";
import { useState } from "react";
import { api, type Project, type RepoStatus } from "../api";
import { AddProject } from "../components/AddProject";
import { ErrorLine, Mark } from "../components/ui";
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

async function checkRepo(id: string): Promise<RepoCheck> {
  const [status, audit] = await Promise.allSettled([
    api.get<RepoStatus>(`/repos/${id}/status?fetch=1`),
    api.post<{ error: string | null }>(`/repos/${id}/audit`, {}),
  ]);
  const r = { ...OK };
  if (status.status === "fulfilled") {
    const { repo, git, ci } = status.value;
    // A repo with no remote has nothing to fetch, so its fetch error isn't news.
    if (!git || (git.error && repo.remote)) r.errors++;
    if (git) Object.assign(r, { behind: git.behind, ahead: git.ahead, changed: git.changed + git.untracked });
    r.ciFailing = !!ci && ci !== "unknown" && ci.conclusion === "failure";
  } else r.errors++;
  // An audit that ran but errored (no lockfile, say) is shown on the Security tab, not here.
  if (audit.status === "rejected") r.errors++;
  return r;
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
  const { data, error } = useData(async () => {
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
    return rows.sort((a, b) => Number(b.needs_you) - Number(a.needs_you) || a.name.localeCompare(b.name));
  }, []);

  async function checkAll(rows: Row[]) {
    const ids = [...new Set(rows.flatMap((r) => r.repoIds))];
    setChecking(true);
    announce(`Checking ${ids.length} repo${ids.length === 1 ? "" : "s"}.`);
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
    setChecking(false);
    announce(`Checks finished for ${ids.length} repo${ids.length === 1 ? "" : "s"}.`);
  }

  function cardCheck(p: Row): { text: string; running: boolean } | null {
    const mine = p.repoIds.map((id) => checks[id]).filter((c) => c !== undefined);
    if (!mine.length || !p.repoIds.length) return null;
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
            <button onClick={() => checkAll(data)} disabled={checking} title="Fetch, read CI and audit dependencies in every repo">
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
            <article key={p.id} className="cell">
              <div className="row" style={{ justifyContent: "space-between", width: "100%" }}>
                <h2 title={p.name}>
                  <Mark />
                  {/* The name is the link; its ::after stretches over the whole cell, so the cell clicks through. */}
                  <button className="cell-link" onClick={() => go("project", p.id)}>
                    <span className="clamp">{p.name}</span>
                  </button>
                </h2>
                {p.needs_you && <span className="tag needs">Needs you</span>}
              </div>
              <span className="label">
                {p.prefix} · {p.repos} repo{p.repos === 1 ? "" : "s"}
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
              <span className="slot label">SEO · A11y · Lighthouse: coming in v0.6</span>
            </article>
          ))}
        </div>
      )}
      {adding && <AddProject onClose={() => setAdding(false)} />}
    </div>
  );
}
