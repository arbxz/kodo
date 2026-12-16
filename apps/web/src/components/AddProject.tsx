import { FolderSearch } from "lucide-react";
import { useState } from "react";
import { api, type Found, type Project } from "../api";
import { useStore } from "../store";
import { Browse } from "./Browse";
import { Dialog, ErrorLine } from "./ui";

/** Add a folder, tick the repos found in it, name the project. A repo already in another project can join this one too. */
export function AddProject({ onClose, project }: { onClose: () => void; project?: { id: string; name: string } }) {
  const go = useStore((s) => s.go);
  const [folder, setFolder] = useState("");
  const [found, setFound] = useState<Found[] | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function scan(dir = folder) {
    setBusy(true);
    setError(null);
    try {
      const list = await api.post<Found[]>("/discover", { folder: dir });
      setFound(list);
      setPicked(new Set(list.filter((f) => !project || !f.inProjects.includes(project.name)).map((f) => f.path)));
      if (!name && list.length) setName(list.length === 1 ? list[0].name : dir.split(/[\\/]/).filter(Boolean).pop() ?? "");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  async function save() {
    setBusy(true);
    setError(null);
    try {
      const paths = [...picked];
      if (project) {
        await api.post(`/projects/${project.id}/repos`, { paths });
        onClose();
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
          <span className="dim">Browse opens Finder. The folder must be inside one you allowed in Settings.</span>
        </label>
      </form>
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
                <span style={{ flex: 1 }}>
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
          {!project && (
            <label className="field">
              <span className="label">Project name</span>
              <input type="text" value={name} onChange={(e) => setName(e.target.value)} required />
            </label>
          )}
          <div className="row" style={{ justifyContent: "flex-end" }}>
            <button onClick={onClose}>Cancel</button>
            <button className="primary" disabled={busy || picked.size === 0 || (!project && !name.trim())} onClick={() => void save()}>
              {project ? `Add ${picked.size} repo${picked.size === 1 ? "" : "s"}` : "Create project"}
            </button>
          </div>
        </div>
      )}
    </Dialog>
  );
}
