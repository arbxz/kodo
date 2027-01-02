import { FolderCheck, FolderSearch, Plus } from "lucide-react";
import { useState } from "react";
import { atLeast, useAction, words } from "../action";
import { api, ApiError, type Found, type Project } from "../api";
import { useStore } from "../store";
import { Browse } from "./Browse";
import { ActionButton, Dialog, ErrorLine } from "./ui";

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
  const [working, setWorking] = useState<"scan" | "allow" | null>(null);
  const { busy, run } = useAction();
  const [error, setError] = useState<string | null>(null);
  /** A folder Kodo isn't allowed to read yet; offered for allowing right here. */
  const [blocked, setBlocked] = useState<string | null>(null);

  async function scan(dir = folder) {
    if (working) return;
    setWorking("scan");
    setError(null);
    setBlocked(null);
    try {
      const list = await atLeast(api.post<Found[]>("/discover", { folder: dir }));
      setFound(list);
      announce(list.length ? `Found ${list.length} repo${list.length === 1 ? "" : "s"}.` : "No git repos in that folder.");
      setPicked(new Set(list.filter((f) => !project || !f.inProjects.includes(project.name)).map((f) => f.path)));
      if (!name && list.length) setName(list.length === 1 ? list[0].name : dir.split(/[\\/]/).filter(Boolean).pop() ?? "");
    } catch (e) {
      if (e instanceof ApiError && e.code === "path_not_allowed") setBlocked(dir);
      else setError(words(e));
    } finally {
      setWorking(null);
    }
  }

  /** Add the folder to the allowed list (as Settings would), then look in it. */
  async function allowAndScan(dir: string) {
    if (working) return;
    setWorking("allow");
    setError(null);
    try {
      await atLeast(api.get<string[]>("/settings/folders").then((current) => api.put("/settings/folders", { folders: [...current, dir] })));
    } catch (e) {
      setError(words(e));
      return;
    } finally {
      setWorking(null);
    }
    await scan(dir);
  }

  const eachMode = mode === "each" && picked.size > 1;

  async function create(): Promise<{ title: string; detail?: string; open?: string }> {
    const paths = [...picked];
    const repos = `${paths.length} repo${paths.length === 1 ? "" : "s"}`;
    if (project) {
      await api.post(`/projects/${project.id}/repos`, { paths });
      return { title: `Added ${repos} to ${project.name}` };
    }
    if (!eachMode) {
      const p = await api.post<Project>("/projects", { name, repoPaths: paths });
      return { title: `${p.name} created`, detail: `With ${repos}.`, open: p.id };
    }
    const made: string[] = [];
    for (const f of found!.filter((x) => picked.has(x.path))) {
      try {
        await api.post<Project>("/projects", { name: f.name, repoPaths: [f.path] });
        made.push(f.name);
      } catch (e) {
        throw new Error(`Made ${made.length ? made.join(", ") : "none"}; stopped at ${f.name}: ${words(e)}`);
      }
    }
    return { title: `${made.length} projects created`, detail: made.join(", ") };
  }

  async function save() {
    const r = await run("save", create, {
      done: ({ title, detail }) => ({ title, detail }),
      failed: project ? "The repos weren't added" : eachMode ? "Not every project was created" : "The project wasn't created",
      onError: setError,
    });
    if (!r.ok) return;
    onClose();
    if (r.value.open) go("project", r.value.open);
    else if (!project) go("projects");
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
            <ActionButton type="submit" icon={FolderSearch} busy={working === "scan"} busyText="Looking…" disabled={!folder.trim()}>
              Find repos
            </ActionButton>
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
            <ActionButton className="primary" icon={FolderCheck} busy={working === "allow"} busyText="Allowing…" onClick={() => void allowAndScan(blocked)}>
              Allow this folder and find repos
            </ActionButton>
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
            <ActionButton className="primary" icon={Plus} busy={busy("save")} busyText={project ? "Adding…" : "Creating…"} disabled={picked.size === 0 || (!project && eachMode === false && !name.trim())} onClick={() => void save()}>
              {project ? `Add ${picked.size} repo${picked.size === 1 ? "" : "s"}` : eachMode ? `Create ${picked.size} projects` : "Create project"}
            </ActionButton>
          </div>
        </div>
      )}
    </Dialog>
  );
}
