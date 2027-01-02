import { ExternalLink, Gauge, Plus, Trash2 } from "lucide-react";
import { useState, type FormEvent } from "react";
import { useAction } from "../action";
import { api, type Site, type SiteCategory, type SiteMetrics, type SiteRun } from "../api";
import { ActionButton, ago, CATEGORIES, CATEGORY_NAMES, ErrorLine, Mark, Score, Scroller } from "../components/ui";
import { useData, useStore } from "../store";

const HISTORY = 12;

/** Lighthouse's metrics in the units people read them in. */
export function metricLine(m: SiteMetrics): string {
  const s = (ms: number) => (ms >= 1000 ? `${(ms / 1000).toFixed(1)} s` : `${ms} ms`);
  return [
    m.lcpMs !== undefined && `LCP ${s(m.lcpMs)}`,
    m.fcpMs !== undefined && `FCP ${s(m.fcpMs)}`,
    m.tbtMs !== undefined && `TBT ${s(m.tbtMs)}`,
    m.cls !== undefined && `CLS ${m.cls}`,
    m.speedIndexMs !== undefined && `Speed index ${s(m.speedIndexMs)}`,
  ]
    .filter(Boolean)
    .join(" · ");
}

/** The change in each category since the last run that scored. */
export function changes(site: Pick<Site, "latest" | "previous">): Partial<Record<SiteCategory, number>> {
  const { latest, previous } = site;
  if (!latest || !previous || latest.error) return {};
  const out: Partial<Record<SiteCategory, number>> = {};
  for (const c of CATEGORIES) {
    const now = latest.scores[c];
    const then = previous.scores[c];
    if (now !== null && then !== null) out[c] = now - then;
  }
  return out;
}

/**
 * Scores over time as one small line per category. Decorative: the history
 * table under it carries the same numbers for anyone not looking at it.
 */
function Trend({ runs }: { runs: SiteRun[] }) {
  const scored = runs.filter((r) => !r.error).reverse();
  if (scored.length < 2) return null;
  const w = 240;
  const h = 48;
  const x = (i: number) => (i / (scored.length - 1)) * (w - 8) + 4;
  const y = (v: number) => h - 4 - (v / 100) * (h - 8);
  return (
    <div className="trend" aria-hidden="true">
      {CATEGORIES.map((c) => {
        const points = scored.map((r, i) => (r.scores[c] === null ? null : `${x(i)},${y(r.scores[c] as number)}`)).filter(Boolean);
        return (
          <figure key={c}>
            <svg viewBox={`0 0 ${w} ${h}`} width="100%" height={h} preserveAspectRatio="none">
              <line x1="0" x2={w} y1={y(90)} y2={y(90)} className="trend-good" />
              <polyline points={points.join(" ")} className="trend-line" />
            </svg>
            <figcaption className="label">{CATEGORY_NAMES[c][0]}</figcaption>
          </figure>
        );
      })}
    </div>
  );
}

function SiteCard({ site, runs, running, removing, onRun, onRemove }: { site: Site; runs: SiteRun[]; running: boolean; removing: boolean; onRun: () => void; onRemove: () => void }) {
  const delta = changes(site);
  const latest = site.latest;
  const audits = latest && !latest.error ? latest.audits : [];
  const name = site.label || site.url;
  return (
    <section className="site stack" aria-labelledby={`site-${site.id}`}>
      <div className="row wrap" style={{ justifyContent: "space-between" }}>
        <h3 id={`site-${site.id}`}>
          {name}{" "}
          <span className="label">
            {site.form_factor} · {site.running ? "checking now" : latest ? `checked ${ago(latest.at)}` : "never checked"}
          </span>
        </h3>
        <div className="row">
          <a className="tag" href={site.url} target="_blank" rel="noreferrer">
            <ExternalLink size={12} aria-hidden="true" /> Open<span className="sr-only"> {name}</span>
          </a>
          <ActionButton icon={Gauge} busy={running || site.running} onClick={onRun}>
            {running || site.running ? "Running…" : "Run Lighthouse"}
            <span className="sr-only"> on {name}</span>
          </ActionButton>
          <ActionButton className="ghost" icon={Trash2} busy={removing} onClick={onRemove} aria-label={`Stop checking ${name}`} title="Stop checking (undo in Activity)" />
        </div>
      </div>
      {site.label && <p className="dim mono url">{site.url}</p>}
      {latest?.error && (
        <p className="error">
          Last run failed: {latest.error.replace(/\.+$/, "")}.{site.previous ? " The scores below are from the run before." : ""}
        </p>
      )}
      {!latest && !site.running && <p className="dim">Run Lighthouse to score this site.</p>}
      {(latest && !latest.error ? latest : site.previous) && (
        <>
          <div className="scores">
            {CATEGORIES.map((c) => (
              <Score
                key={c}
                category={c}
                score={(latest && !latest.error ? latest : site.previous)?.scores[c] ?? null}
                change={delta[c]}
                dropped={site.drops.includes(c)}
              />
            ))}
          </div>
          {latest && !latest.error && metricLine(latest.metrics) && <p className="mono dim metrics">{metricLine(latest.metrics)}</p>}
        </>
      )}
      <Trend runs={runs} />
      {audits.length > 0 && (
        <Scroller label={`Failing audits for ${name}`}>
          <table>
            <caption className="sr-only">Failing audits for {name}</caption>
            <thead>
              <tr>
                <th>Category</th>
                <th>Audit</th>
                <th>Score</th>
                <th>Value</th>
              </tr>
            </thead>
            <tbody>
              {audits.map((a) => (
                <tr key={a.category + a.id}>
                  <td>{CATEGORY_NAMES[a.category][0]}</td>
                  <td>{a.title.replace(/`/g, "")}</td>
                  <td className="num">{a.score}</td>
                  <td className="num">{a.displayValue ?? ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Scroller>
      )}
      {runs.length > 1 && (
        <details>
          <summary>Run history ({runs.length})</summary>
          <Scroller label={`Run history for ${name}`}>
            <table>
              <thead>
                <tr>
                  <th>When</th>
                  {CATEGORIES.map((c) => (
                    <th key={c}>{CATEGORY_NAMES[c][0]}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {runs.map((r) => (
                  <tr key={r.id}>
                    <td className="num">{new Date(r.at).toLocaleString()}</td>
                    {r.error ? (
                      <td colSpan={4} className="dim">
                        Failed: {r.error}
                      </td>
                    ) : (
                      CATEGORIES.map((c) => (
                        <td key={c} className="num">
                          {r.scores[c] ?? "—"}
                        </td>
                      ))
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </Scroller>
        </details>
      )}
    </section>
  );
}

/** A project's sites and their Lighthouse scores: SEO, accessibility, performance, best practices. */
export function SiteHealth({ projectId }: { projectId: string }) {
  const announce = useStore((s) => s.announce);
  const [url, setUrl] = useState("");
  const [label, setLabel] = useState("");
  const [formFactor, setFormFactor] = useState<"mobile" | "desktop">("mobile");
  const [error, setError] = useState<string | null>(null);
  const { busy, run } = useAction();
  const [runningAll, setRunningAll] = useState(false);
  const { data, error: loadError } = useData(async () => {
    const sites = await api.get<Site[]>(`/projects/${projectId}/sites`);
    const runs = await Promise.all(sites.map((s) => api.get<SiteRun[]>(`/sites/${s.id}/runs?limit=${HISTORY}`)));
    return sites.map((site, i) => ({ site, runs: runs[i] ?? [] }));
  }, [projectId]);

  async function add(e: FormEvent) {
    e.preventDefault();
    await run(
      "add-site",
      async () => {
        const site = await api.post<Site>(`/projects/${projectId}/sites`, { url, label: label || undefined, form_factor: formFactor });
        setUrl("");
        setLabel("");
        return site;
      },
      { done: (site) => ({ title: `${site.label || site.url} added`, detail: "Run Lighthouse to score it." }), failed: "The site wasn't added", onError: setError },
    );
  }

  /** Lighthouse takes a while and the person may have left the page, so the card says how it ended. */
  async function score(site: Site) {
    const name = site.label || site.url;
    announce(`Running Lighthouse on ${name}.`);
    await run(
      `run-${site.id}`,
      async () => {
        const done = await api.post<Site>(`/sites/${site.id}/run`);
        // A run that couldn't score is stored with its error; to the person it failed.
        if (done.latest?.error) throw new Error(done.latest.error);
        return done;
      },
      {
        done: ({ latest }) => ({ title: `Lighthouse finished on ${name}`, detail: latest ? CATEGORIES.map((c) => `${CATEGORY_NAMES[c][0]} ${latest.scores[c] ?? "not scored"}`).join(", ") : undefined }),
        failed: `Lighthouse couldn't score ${name}`,
      },
    );
  }

  async function runAll() {
    if (!data || runningAll) return;
    setRunningAll(true);
    for (const { site } of data) await score(site);
    setRunningAll(false);
  }

  async function remove(site: Site) {
    await run(`remove-${site.id}`, () => api.post(`/sites/${site.id}/remove`, { confirm: true }), {
      done: () => ({ title: `Stopped checking ${site.label || site.url}`, detail: "Undo is in Activity.", link: { label: "See activity", page: "activity" } }),
      failed: "The site wasn't removed",
      onError: setError,
    });
  }

  return (
    <div className="section">
      <div className="row wrap" style={{ justifyContent: "space-between" }}>
        <h2 className="h3">
          <Mark /> Site health
        </h2>
        {data && data.length > 0 && (
          <ActionButton className="primary" icon={Gauge} busy={runningAll} busyText="Running…" onClick={() => void runAll()}>
            Run all
          </ActionButton>
        )}
      </div>
      <p className="dim">
        Lighthouse runs on this computer in a headless Chrome and scores performance, accessibility, best practices and SEO. Nothing is sent to a
        cloud service; the page is loaded like a browser would. Sites are checked again every week with the dependency audits.
      </p>
      <form className="row wrap site-form" onSubmit={(e) => void add(e)}>
        <label className="field">
          <span className="label">URL</span>
          <input type="url" required value={url} onChange={(e) => setUrl(e.target.value)} placeholder="http://localhost:3000" />
        </label>
        <label className="field">
          <span className="label">Name (optional)</span>
          <input type="text" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Preview" maxLength={80} />
        </label>
        <label className="field">
          <span className="label">Device</span>
          <select value={formFactor} onChange={(e) => setFormFactor(e.target.value as "mobile" | "desktop")}>
            <option value="mobile">Mobile</option>
            <option value="desktop">Desktop</option>
          </select>
        </label>
        <ActionButton type="submit" icon={Plus} busy={busy("add-site")} busyText="Adding…" disabled={!url.trim()}>
          Add site
        </ActionButton>
      </form>
      <ErrorLine error={error ?? loadError} />
      {data && data.length === 0 && <p className="dim">No sites yet. Add a local preview or a deployed URL to start.</p>}
      {data?.map(({ site, runs }) => (
        <SiteCard key={site.id} site={site} runs={runs} running={busy(`run-${site.id}`)} removing={busy(`remove-${site.id}`)} onRun={() => void score(site)} onRemove={() => void remove(site)} />
      ))}
    </div>
  );
}
