import { Plus } from "lucide-react";
import { useState } from "react";
import { api, type Project } from "../api";
import { AddProject } from "../components/AddProject";
import { ErrorLine, Mark } from "../components/ui";
import { useData, useStore } from "../store";

interface Row extends Project {
  repos: number;
  open: number;
  blocked: number;
}

/** The home grid: one cell per project, "needs you" first. */
export function Projects() {
  const go = useStore((s) => s.go);
  const [adding, setAdding] = useState(false);
  const { data, error } = useData(async () => {
    const list = await api.get<Project[]>("/projects");
    const rows = await Promise.all(
      list.map(async (p) => {
        const [full, board] = await Promise.all([
          api.get<{ repos: unknown[] }>(`/projects/${p.id}`),
          api.get<{ columns: { tickets: { is_blocked?: boolean }[] }[] }>(`/projects/${p.id}/board`),
        ]);
        const open = board.columns.slice(0, -1).flatMap((c) => c.tickets);
        return { ...p, repos: full.repos.length, open: open.length, blocked: open.filter((t) => t.is_blocked).length };
      }),
    );
    return rows.sort((a, b) => Number(b.needs_you) - Number(a.needs_you) || a.name.localeCompare(b.name));
  }, []);

  return (
    <div className="page">
      <div className="page-head">
        <h1>Projects</h1>
        <button className="primary" onClick={() => setAdding(true)}>
          <Plus size={14} aria-hidden="true" /> Add project
        </button>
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
            <button key={p.id} className="cell" onClick={() => go("project", p.id)}>
              <div className="row" style={{ justifyContent: "space-between", width: "100%" }}>
                <h2>
                  <Mark /> {p.name}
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
              <span className="slot label">SEO · A11y · Lighthouse: coming in v0.6</span>
            </button>
          ))}
        </div>
      )}
      {adding && <AddProject onClose={() => setAdding(false)} />}
    </div>
  );
}
