import { Plus, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "../api";
import { Browse } from "../components/Browse";
import { ErrorLine, Scroller } from "../components/ui";

const MCP_SNIPPET = (bin: string) => `{
  "mcpServers": {
    "kodo": {
      "command": "node",
      "args": ["${bin}"]
    }
  }
}`;

/** Allowed folders, and how to connect Claude. */
export function Settings() {
  const [folders, setFolders] = useState<string[]>([]);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    api.get<string[]>("/settings/folders").then(setFolders, (e: Error) => setError(e.message));
  }, []);

  async function save(next: string[]) {
    setError(null);
    setSaved(false);
    try {
      setFolders(await api.put<string[]>("/settings/folders", { folders: next }));
      setDraft("");
      setSaved(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  return (
    <div className="page" style={{ maxWidth: 820 }}>
      <div className="page-head">
        <h1>Settings</h1>
      </div>
      <div className="stack">
        <h3 className="label">Allowed folders</h3>
        <p className="dim">Kodo only reads repos inside these folders, and so does Claude through MCP.</p>
        <ul className="list">
          {folders.map((f) => (
            <li key={f}>
              <span className="mono">{f}</span>
              <button className="icon" aria-label={`Remove ${f}`} onClick={() => void save(folders.filter((x) => x !== f))}>
                <Trash2 size={14} aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
        <form
          className="row wrap"
          onSubmit={(e) => {
            e.preventDefault();
            if (draft.trim()) void save([...folders, draft.trim()]);
          }}
        >
          <input type="text" aria-label="Folder to allow" placeholder="~/code" value={draft} onChange={(e) => setDraft(e.target.value)} />
          <Browse label="Browse and allow" onError={setError} onPick={(p) => void save([...folders, p])} />
          <button type="submit">
            <Plus size={14} aria-hidden="true" /> Allow folder
          </button>
        </form>
        <ErrorLine error={error} />
        {saved && <p role="status" className="dim">Saved.</p>}

        <h3 className="label" style={{ marginTop: 24 }}>Connect Claude</h3>
        <p className="dim">
          Add this to Claude Desktop's config (Settings → Developer → Edit config), or run <span className="mono">claude mcp add kodo -- node &lt;path&gt;</span> for Claude Code.
          Use the full path to <span className="mono">packages/mcp/dist/bin.js</span> in your Kodo folder. Claude's changes show up here as they happen.
        </p>
        <Scroller label="Claude Desktop config">
<pre className="mono" style={{ background: "var(--panel-2)", border: "1px solid var(--line-strong)", padding: 12, margin: 0, width: "max-content", minWidth: "100%" }}>
          {MCP_SNIPPET("/path/to/kodo/packages/mcp/dist/bin.js")}
        </pre>
</Scroller>
      </div>
    </div>
  );
}
