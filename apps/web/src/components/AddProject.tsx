import { FolderSearch } from "lucide-react";
import { useState } from "react";
import { api, ApiError, type Found, type Project } from "../api";
import { useStore } from "../store";
import { Browse } from "./Browse";
import { Dialog, ErrorLine } from "./ui";

/** Add a folder, tick the repos found in it, name the project. A repo already in another project can join this one too. */
export function AddProject({ onClose, project }: { onClose: () => void; project?: { id: string; name: string } }) {
  const go = useStore((s) => s.go);
  const announce = useStore((s) => s.announce);
  const [folder, setFolder] = useState("");
  const [found, setFound] = useState<Found[] | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [name, setName] = useState("");
  /** One project holding every ticked repo, or a project for each. */
  const [mode, setMode] = useState<"one" | "each">("one");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** A folder Kodo isn't allowed to read yet; offered for allowing right here. */
  const [blocked, setBlocked] = useState<string | null>(null);

  async function scan(dir = folder) {
    setBusy(true);
    setError(null);
    setBlocked(null);
    try {
      const list = await api.post<Found[]>("/discover", { folder: dir });
      setFound(list);
      announce(list.length ? `Found ${list.length} repo${list.length === 1 ? "" : "s"}.` : "No git repos in that folder.");
      setPicked(new Set(list.filter((f) => !project || !f.inProjects.includes(project.name)).map((f) => f.path)));
      if (!name && list.length) setName(list.length === 1 ? list[0].name : dir.split(/[\\/]/).filter(Boolean).pop() ?? "");
    } catch (e) {
      if (e instanceof ApiError && e.code === "path_not_allowed") setBlocked(dir);
      else setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  /** Add the folder to the allowed list (as Settings would), then look in it. */
  async function allowAndScan(dir: string) {
    setBusy(true);
    setError(null);
    try {
      const current = await api.get<string[]>("/settings/folders");
      await api.put("/settings/folders", { folders: [...current, dir] });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(false);
      return;
    }
    setBusy(false);
    await scan(dir);
  }

  const eachMode = mode === "each" && picked.size > 1;

  async function save() {
    setBusy(true);
    setError(null);
    try {
      const paths = [...picked];
      if (project) {
        await api.post(`/projects/${project.id}/repos`, { paths });
        onClose();
      } else if (eachMode) {
        const made: string[] = [];
        for (const f of found!.filter((x) => picked.has(x.path))) {
          try {
            await api.post<Project>("/projects", { name: f.name, repoPaths: [f.path] });
            made.push(f.name);
          } catch (e) {
            throw new Error(`Made ${made.length ? made.join(", ") : "none"}; stopped at ${f.name}: ${e instanceof Error ? e.message : String(e)}`);
          }
        }
        onClose();
        go("projects");
      } else {
        const p = await api.post<Project>("/projects", { name, repoPaths: paths });
        onClose();
        go("project", p.id);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog title={project ? `Add repos to ${project.name}` : "Add project"} onClose={onClose}>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          void scan();
        }}
      >
        <label className="field">
          <span className="label">Folder</span>
          <div className="row">
            <input type="text" value={folder} onChange={(e) => setFolder(e.target.value)} placeholder="~/code/kodo" required />
            <Browse
              onError={setError}
              onPick={(p) => {
                setFolder(p);
                void scan(p);
              }}
            />
            <button type="submit" disabled={busy || !folder.trim()}>
              <FolderSearch size={14} aria-hidden="true" /> Find repos
            </button>
          </div>
          <span className="dim">Browse opens Finder. Pick one repo, or a folder with several inside.</span>
        </label>
      </form>
      {blocked && (
        <div className="stack" style={{ gap: 8, border: "1px solid var(--line-strong)", padding: 12, background: "var(--panel-2)" }} role="alert">
          <p>
            Kodo hasn't been allowed to read <span className="mono">{blocked}</span> yet. Kodo, and Claude through it, only read repos in folders you allow.
          </p>
          <div className="row">
            <button className="primary" disabled={busy} onClick={() => void allowAndScan(blocked)}>
              Allow this folder and find repos
            </button>
          </div>
          <span className="dim" style={{ fontSize: 12 }}>You can remove it later in Settings.</span>
        </div>
      )}
      <ErrorLine error={error} />
      {found && (
        <div className="stack">
          {found.length === 0 && <p className="dim">No git repos in that folder.</p>}
          <div>
            {found.map((f) => (
              <label key={f.path} className="pick">
                <input
                  type="checkbox"
                  checked={picked.has(f.path)}
                  onChange={(e) => {
                    const next = new Set(picked);
                    if (e.target.checked) next.add(f.path);
                    else next.delete(f.path);
                    setPicked(next);
                  }}
                />
                <span className="pick-text">
                  <b>{f.name}</b>{" "}
                  <span className="mono dim" style={{ fontSize: 12 }}>
                    {f.path}
                  </span>
                  {f.members.length > 1 && <span className="dim"> · {f.members.length} packages</span>}
                </span>
                {f.inProjects.length > 0 && <span className="tag">Also in {f.inProjects.join(", ")}</span>}
              </label>
            ))}
          </div>
          {found.length > 1 && (
            <div className="row">
              <button type="button" className="ghost" onClick={() => setPicked(new Set(found.map((f) => f.path)))}>
                Select all
              </button>
              <button type="button" className="ghost" onClick={() => setPicked(new Set())}>
                Select none
              </button>
            </div>
          )}
          {!project && picked.size > 1 && (
            <fieldset className="stack" style={{ border: 0, padding: 0, margin: 0, gap: 6 }}>
              <legend className="label" style={{ marginBottom: 6 }}>Make</legend>
              <label className="row">
                <input type="radio" name="mode" checked={mode === "one"} onChange={() => setMode("one")} /> One project with these {picked.size} repos
              </label>
              <label className="row">
                <input type="radio" name="mode" checked={mode === "each"} onChange={() => setMode("each")} /> A separate project for each repo
              </label>
            </fieldset>
          )}
          {!project && (mode === "one" || picked.size <= 1) && (
            <label className="field">
              <span className="label">Project name</span>
              <input type="text" value={name} onChange={(e) => setName(e.target.value)} required />
            </label>
          )}
          <div className="row" style={{ justifyContent: "flex-end" }}>
            <button onClick={onClose}>Cancel</button>
            <button className="primary" disabled={busy || picked.size === 0 || (!project && eachMode === false && !name.trim())} onClick={() => void save()}>
              {project ? `Add ${picked.size} repo${picked.size === 1 ? "" : "s"}` : eachMode ? `Create ${picked.size} projects` : "Create project"}
            </button>
          </div>
        </div>
      )}
    </Dialog>
  );
}
