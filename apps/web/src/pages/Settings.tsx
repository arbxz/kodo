import { ClipboardCopy, Plus, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { useAction } from "../action";
import { api } from "../api";
import { useStore } from "../store";
import { Browse } from "../components/Browse";
import { ActionButton, ErrorLine } from "../components/ui";
import { Transfer } from "../components/Transfer";
import { Updates } from "../components/Updates";

interface McpLaunch {
  command: string;
  args: string[];
}
const FALLBACK: McpLaunch = { command: "node", args: ["/path/to/kodo/packages/mcp/dist/bin.js"] };
const desktopConfig = (m: McpLaunch) => JSON.stringify({ mcpServers: { kodo: { command: m.command, args: m.args } } }, null, 2);
const quote = (a: string) => (/^[\w./:@-]+$/.test(a) ? a : `'${a.replace(/'/g, "'\\''")}'`);
const codeCommand = (m: McpLaunch) => ["claude mcp add kodo --", m.command, ...m.args].map((a, i) => (i === 0 ? a : quote(a))).join(" ");

function Copy({ text, what }: { text: string; what: string }) {
  const notify = useStore((s) => s.notify);
  return (
    <button
      type="button"
      onClick={() =>
        navigator.clipboard.writeText(text).then(
          () => notify({ key: "copy", tone: "done", title: `${what} copied` }),
          () => notify({ key: "copy", tone: "failed", title: `Couldn't copy the ${what.toLowerCase()}`, detail: "Select it and copy instead." }),
        )
      }
    >
      <ClipboardCopy size={14} aria-hidden="true" /> Copy {what.toLowerCase()}
    </button>
  );
}

const OTHER_APPS = [
  { name: "gnom", url: "https://github.com/arbxz/gnom", what: "Finds the disk space dev work leaves behind (node_modules, build output, package caches, unused containers) and deletes what you pick." },
  { name: "fujin", url: "https://github.com/arbxz/fujin", what: "Audits your JavaScript projects for vulnerable dependencies, and fixes them on a local branch after checking the build." },
];

export function OtherApps() {
  return (
    <>
      <h3 className="label" style={{ marginTop: 24 }}>Works well with</h3>
      <p className="dim">Each app works on its own.</p>
      <ul className="list">
        {OTHER_APPS.map((a) => (
          <li key={a.name}>
            <div>
              <a href={a.url} target="_blank" rel="noreferrer">{a.name}</a>
              <p className="dim">{a.what}</p>
            </div>
          </li>
        ))}
      </ul>
    </>
  );
}

/** Updates (desktop app), allowed folders, how to connect Claude, the other apps, and moving data to another computer. */
export function Settings() {
  const [folders, setFolders] = useState<string[]>([]);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const { busy, run } = useAction();
  const [mcp, setMcp] = useState<McpLaunch | null>(null);
  useEffect(() => {
    api.get<{ mcp: McpLaunch | null }>("/connect").then((c) => setMcp(c.mcp), () => setMcp(null));
  }, []);
  useEffect(() => {
    api.get<string[]>("/settings/folders").then(setFolders, (e: Error) => setError(e.message));
  }, []);

  async function save(next: string[], what: "allow" | "remove", folder: string) {
    // The whole list is saved each time, so one change finishes before the next starts.
    const r = await run("folders", () => api.put<string[]>("/settings/folders", { folders: next }), {
      done: () => ({ title: what === "allow" ? "Folder allowed" : "Folder removed", detail: folder }),
      failed: what === "allow" ? "The folder wasn't allowed" : "The folder wasn't removed",
      onError: setError,
    });
    if (!r.ok) return;
    setFolders(r.value);
    if (what === "allow") setDraft("");
  }

  function allow(folder: string) {
    if (!folder) return;
    setRemoving(null);
    void save([...folders, folder], "allow", folder);
  }

  return (
    <div className="page">
      <div className="page-head">
        <h1>Settings</h1>
      </div>
      <div className="stack">
        <Updates />

        <h3 className="label">Allowed folders</h3>
        <p className="dim">Kodo only reads repos inside these folders, and so does Claude through MCP.</p>
        <ul className="list">
          {folders.map((f) => (
            <li key={f}>
              <span className="mono">{f}</span>
              <ActionButton
                className="icon"
                icon={Trash2}
                busy={busy("folders") && removing === f}
                disabled={busy("folders") && removing !== f}
                aria-label={`Remove ${f}`}
                onClick={() => {
                  setRemoving(f);
                  void save(folders.filter((x) => x !== f), "remove", f);
                }}
              />
            </li>
          ))}
        </ul>
        <form
          className="row wrap"
          onSubmit={(e) => {
            e.preventDefault();
            allow(draft.trim());
          }}
        >
          <input type="text" aria-label="Folder to allow" placeholder="~/code" value={draft} onChange={(e) => setDraft(e.target.value)} />
          <Browse label="Browse and allow" onError={setError} onPick={allow} />
          <ActionButton type="submit" icon={Plus} busy={busy("folders") && removing === null} busyText="Saving…">
            Allow folder
          </ActionButton>
        </form>
        <ErrorLine error={error} />

        <h3 className="label" style={{ marginTop: 24 }}>Connect Claude</h3>
        <p className="dim">
          Claude manages your tickets, todos and ideas through Kodo's MCP server. Its changes show up here as they happen.
          {!mcp && " Use the full path to packages/mcp/dist/bin.js in your Kodo folder."}
        </p>
        <h4 className="label">Claude Code: run in a terminal</h4>
        <pre className="mono code-block">{codeCommand(mcp ?? FALLBACK)}</pre>
        <div className="row">
          <Copy text={codeCommand(mcp ?? FALLBACK)} what="Command" />
        </div>
        <h4 className="label">Claude Desktop: Settings → Developer → Edit config</h4>
        <pre className="mono code-block">{desktopConfig(mcp ?? FALLBACK)}</pre>
        <div className="row">
          <Copy text={desktopConfig(mcp ?? FALLBACK)} what="Config" />
        </div>

        <Transfer />

        <OtherApps />
      </div>
    </div>
  );
}
