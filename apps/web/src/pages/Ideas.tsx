import { Archive, Loader } from "lucide-react";
import { useState } from "react";
import { useAction } from "../action";
import { api, type Idea } from "../api";
import { ActionButton, ago, ErrorLine } from "../components/ui";
import { useData } from "../store";

/** The scratchpad: write it down, tag it with #words, Enter saves. */
export function Ideas() {
  const [text, setText] = useState("");
  const [tag, setTag] = useState("");
  const { busy, run } = useAction();
  const [error, setError] = useState<string | null>(null);
  const { data, error: loadError } = useData(() => api.get<Idea[]>(`/ideas${tag ? `?tag=${encodeURIComponent(tag)}` : ""}`), [tag]);

  function save() {
    const body = text.trim();
    if (!body) return;
    const tags = [...body.matchAll(/(^|\s)#([\w-]{1,40})/g)].map((m) => m[2].toLowerCase());
    void run("idea", () => api.post("/ideas", { text: body, tags }).then(() => setText((now) => (now.trim() === body ? "" : now))), {
      done: () => ({ title: "Idea saved" }),
      failed: "The idea wasn't saved",
      onError: setError,
    });
  }

  const allTags = [...new Set((data ?? []).flatMap((i) => i.tags))].sort();
  return (
    <div className="page">
      <div className="page-head">
        <h1>Ideas</h1>
      </div>
      <label className="field capture">
        <span className="label">Write it down before it's gone · #tags · Enter saves, Shift+Enter for a new line</span>
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              save();
            }
          }}
        />
        {busy("idea") && (
          <span className="saving label">
            <Loader size={12} className="spin" aria-hidden="true" /> Saving…
          </span>
        )}
      </label>
      <ErrorLine error={error ?? loadError} />
      {allTags.length > 0 && (
        <div className="row" style={{ margin: "16px 0", flexWrap: "wrap" }}>
          <span className="label">Tag</span>
          <button className={tag ? "ghost" : "primary"} onClick={() => setTag("")}>
            All
          </button>
          {allTags.map((t) => (
            <button key={t} className={tag === t ? "primary" : "ghost"} onClick={() => setTag(t)}>
              #{t}
            </button>
          ))}
        </div>
      )}
      <ul className="list" style={{ marginTop: 16 }}>
        {data?.map((i) => (
          <li key={i.id}>
            <div className="stack" style={{ gap: 6 }}>
              <p>{i.text}</p>
              <span className="label">{ago(i.created_at)}</span>
            </div>
            <ActionButton
              className="icon ghost"
              icon={Archive}
              busy={busy(`archive-${i.id}`)}
              aria-label="Archive idea"
              onClick={() =>
                void run(`archive-${i.id}`, () => api.post(`/ideas/${i.id}/archive`, { confirm: true }), {
                  done: () => ({ title: "Idea archived", detail: "Undo is in Activity.", link: { label: "See activity", page: "activity" } }),
                  failed: "The idea wasn't archived",
                  onError: setError,
                })
              }
            />
          </li>
        ))}
      </ul>
      {data?.length === 0 && <p className="dim">Nothing yet.</p>}
    </div>
  );
}
