import { Download, FileJson, FileSearch, Upload } from "lucide-react";
import { useState } from "react";
import { useAction, words } from "../action";
import { api } from "../api";
import { useStore } from "../store";
import { Browse } from "./Browse";
import { ActionButton, ErrorLine } from "./ui";

/** What the core's import says it did, or would do on a dry run. */
export interface ImportReport {
  dry_run: boolean;
  projects: { added: number; already_here: number; renamed: { from: string; to: string }[]; prefixes: { project: string; from: string; to: string }[] };
  epics: number; tickets: number; links: number; todos: number; ideas: number; sites: number; site_runs: number;
  already_here: number;
  repos: { linked: { name: string; path: string }[]; missing: { name: string; path: string; reason: string }[]; missing_parent: string | null };
}

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** One sentence for what an import adds. */
export function summary(r: ImportReport): string {
  const parts = [
    count(r.projects.added, "project"),
    count(r.tickets, "ticket"),
    count(r.todos, "todo"),
    count(r.ideas, "idea"),
    count(r.sites, "site"),
  ];
  const here = r.projects.already_here + r.already_here;
  return `${r.dry_run ? "Will add" : "Added"} ${parts.join(", ")}.${here ? ` ${count(here, "item")} ${here === 1 ? "is already here and stays as it is" : "are already here and stay as they are"}.` : ""}`;
}

/** The import's findings: what comes in, renamed projects, and repos not found here. */
export function ImportPreview({ report }: { report: ImportReport }) {
  return (
    <div className="stack">
      <p>{summary(report)}</p>
      {report.projects.renamed.map((n) => (
        <p key={n.from} className="dim">
          A project called {n.from} was already here, so this one {report.dry_run ? "comes" : "came"} in as {n.to}.
        </p>
      ))}
      {report.projects.prefixes.map((n) => (
        <p key={n.project} className="dim">
          {n.from} is another project's ticket prefix here, so {n.project}'s tickets {report.dry_run ? "become" : "became"} {n.to}-1, {n.to}-2 and so on.
        </p>
      ))}
      {report.repos.linked.length > 0 && <p className="dim">{count(report.repos.linked.length, "repo")} found on this computer.</p>}
      {report.repos.missing.length > 0 && (
        <>
          <p>
            {count(report.repos.missing.length, "repo")} not found here. Their tickets {report.dry_run ? "come" : "came"} in without a repo{report.dry_run ? ", unless you point Kodo at where the repos are now" : ""}.
          </p>
          <ul className="list">
            {report.repos.missing.map((m) => (
              <li key={m.path}>
                <span>
                  {m.name} <span className="mono dim">{m.path}</span>: {m.reason}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

/** Settings → Move your data: save everything to a file, or add a file from another Kodo. */
export function Transfer() {
  const { busy, run } = useAction();
  const [exportFolder, setExportFolder] = useState("");
  const [saved, setSaved] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);

  const [file, setFile] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [report, setReport] = useState<ImportReport | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [choosing, setChoosing] = useState(false);
  const reading = busy("import-check");
  const importing = busy("import");

  async function save(folder: string) {
    setSaved(null);
    const r = await run("export", () => api.post<{ path: string }>("/export", { folder }), {
      done: ({ path }) => ({ title: "Export saved", detail: path }),
      failed: "The export wasn't saved",
      onError: setExportError,
    });
    if (r.ok) setSaved(r.value.path);
  }

  async function check(path: string, dryRun: boolean) {
    // One at a time: a check and an import read the same file into the same report.
    if (reading || importing) return;
    const remap = from.trim() && to.trim() ? [{ from: from.trim(), to: to.trim() }] : undefined;
    const r = await run(dryRun ? "import-check" : "import", () => api.post<ImportReport>("/import", { path, dry_run: dryRun, ...(remap ? { remap } : {}) }), {
      done: (x) => (dryRun ? { title: "File checked, nothing added yet", detail: summary(x) } : { title: "Import done", detail: summary(x), link: { label: "See projects", page: "projects" } }),
      failed: dryRun ? "The file couldn't be checked" : "The import didn't go through",
      onError: setImportError,
    });
    if (!r.ok) return setReport(null);
    setReport(r.value);
    // The card about the check has done its job once the import is in.
    if (!dryRun) useStore.getState().clearNotice("import-check");
    if (dryRun && r.value.repos.missing_parent && !from) setFrom(r.value.repos.missing_parent);
  }

  async function chooseFile() {
    if (choosing) return;
    setImportError(null);
    setChoosing(true);
    try {
      const { path } = await api.post<{ path: string | null }>("/pick-file");
      if (!path) return;
      setFile(path);
      setReport(null);
      setFrom("");
      setTo("");
      void check(path, true);
    } catch (e) {
      setImportError(words(e));
    } finally {
      setChoosing(false);
    }
  }

  return (
    <div className="stack">
      <h3 className="label" style={{ marginTop: 24 }}>Move your data</h3>
      <p className="dim">
        Export saves your projects, boards, tickets, todos, ideas and sites to one file, to import into Kodo on another computer. Advisories,
        checks and the activity log stay behind; Kodo works them out again there.
      </p>

      <h4 className="label">Export</h4>
      <form
        className="row wrap"
        onSubmit={(e) => {
          e.preventDefault();
          if (exportFolder.trim()) void save(exportFolder.trim());
        }}
      >
        <input type="text" aria-label="Folder to save the export in" placeholder="~/Desktop" value={exportFolder} onChange={(e) => setExportFolder(e.target.value)} />
        <Browse label="Choose folder and export" onError={setExportError} onPick={(p) => { setExportFolder(p); void save(p); }} />
        <ActionButton type="submit" icon={Download} busy={busy("export")} busyText="Exporting…">
          Export
        </ActionButton>
      </form>
      <ErrorLine error={exportError} />
      {saved && (
        <p className="dim">
          Saved to <span className="mono">{saved}</span>
        </p>
      )}

      <h4 className="label">Import</h4>
      <p className="dim">Import adds to what's here and never replaces it. Kodo shows what the file holds before anything changes.</p>
      <form
        className="row wrap"
        onSubmit={(e) => {
          e.preventDefault();
          if (file.trim()) void check(file.trim(), true);
        }}
      >
        <input
          type="text"
          aria-label="Export file to import"
          placeholder="~/Downloads/kodo-export.json"
          value={file}
          onChange={(e) => {
            setFile(e.target.value);
            setReport(null);
          }}
        />
        <ActionButton icon={FileJson} busy={choosing} busyText="Choosing…" onClick={() => void chooseFile()}>
          Choose file
        </ActionButton>
        <ActionButton type="submit" icon={FileSearch} busy={reading} busyText="Checking…">
          Check file
        </ActionButton>
      </form>
      <ErrorLine error={importError} />
      {report && (
        <>
          <ImportPreview report={report} />
          {report.dry_run && report.repos.missing.length > 0 && (
            <form
              className="stack"
              onSubmit={(e) => {
                e.preventDefault();
                void check(file.trim(), true);
              }}
            >
              <p className="dim">If the repos are in another folder here, say where. The folder must be allowed above.</p>
              <div className="row wrap">
                <label className="stack">
                  <span className="label">Repos were under</span>
                  <input type="text" className="mono" value={from} onChange={(e) => setFrom(e.target.value)} />
                </label>
                <label className="stack">
                  <span className="label">On this computer they're under</span>
                  <input type="text" className="mono" placeholder="~/code" value={to} onChange={(e) => setTo(e.target.value)} />
                </label>
              </div>
              <div className="row wrap">
                <Browse label="Choose that folder" onError={setImportError} onPick={setTo} />
                <ActionButton type="submit" icon={FileSearch} busy={reading} busyText="Checking…" disabled={!from.trim() || !to.trim()}>
                  Check again
                </ActionButton>
              </div>
            </form>
          )}
          {report.dry_run && (
            <div className="row">
              <ActionButton className="primary" icon={Upload} busy={importing} busyText="Importing…" onClick={() => void check(file.trim(), false)}>
                Import
              </ActionButton>
            </div>
          )}
        </>
      )}
    </div>
  );
}
