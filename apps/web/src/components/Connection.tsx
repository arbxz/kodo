import { Bot, BotOff, Check, CircleDashed, Loader, X } from "lucide-react";
import { useEffect, useState } from "react";
import { api, type McpCall, type McpStatus } from "../api";
import { useData, useStore } from "../store";
import { ago, ErrorLine } from "./ui";

const SHOWN = 6;

/** Connected AI clients and their calls, loaded again whenever one connects, leaves or calls a tool. */
function useMcp(limit: number) {
  const mcpVersion = useStore((s) => s.mcpVersion);
  return useData(() => api.get<McpStatus>(`/mcp?limit=${limit}`), [limit, mcpVersion]);
}

export function chipText(s: McpStatus): string {
  const names = [...new Set(s.sessions.map((x) => x.client))];
  if (!names.length) return "No AI connected";
  return names.length === 1 ? `${names[0]} connected` : `${names.length} AIs connected`;
}

/** In the top bar on every page: is an AI connected, and which one. Opens the details. */
export function ConnectionChip() {
  const go = useStore((s) => s.go);
  const { data } = useMcp(1);
  if (!data) return null;
  const on = data.sessions.length > 0;
  return (
    <button className={`ai-chip label${on ? " on" : ""}`} title="See what AI clients are doing in Kodo" onClick={() => go("activity")}>
      {on ? <Bot size={16} aria-hidden="true" /> : <BotOff size={16} aria-hidden="true" />}
      <span className="ai-text">{chipText(data)}</span>
    </button>
  );
}

function took(ms: number): string {
  if (ms < 1) return "<1 ms";
  return ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`;
}

export function CallState({ call }: { call: McpCall }) {
  if (call.state === "running") {
    return (
      <span className="tag">
        <Loader size={12} className="spin" aria-hidden="true" /> Running
      </span>
    );
  }
  if (call.state === "failed") {
    return (
      <span className="tag fail">
        <X size={12} aria-hidden="true" /> Failed{call.error ? `: ${call.error.replace(/_/g, " ")}` : ""}
      </span>
    );
  }
  if (call.state === "interrupted") {
    return (
      <span className="tag dim" title="The client disconnected before this finished">
        <CircleDashed size={12} aria-hidden="true" /> Interrupted
      </span>
    );
  }
  return (
    <span className="tag ok">
      <Check size={12} aria-hidden="true" /> Done
    </span>
  );
}

/** The connection panel's content, from data alone so tests can render it. */
export function ConnectionPanel({ status, all, onToggle, onConnect }: { status: McpStatus; all: boolean; onToggle: () => void; onConnect: () => void }) {
  const calls = all ? status.calls : status.calls.slice(0, SHOWN);
  const several = new Set(status.calls.map((c) => c.client)).size > 1;
  return (
    <section className="connection" aria-labelledby="connection-title">
      <h2 className="group-head" id="connection-title">
        AI connection
      </h2>
      {status.sessions.map((s) => (
        <div className="client" key={s.id}>
          <Bot size={20} aria-hidden="true" />
          <b>{s.client}</b>
          {s.version && <span className="mono dim">{s.version}</span>}
          <span className="tag new">Connected</span>
          <span className="label">
            since {new Date(s.started_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })} · {s.calls} call{s.calls === 1 ? "" : "s"}
            {s.last_call_at && ` · last ${ago(s.last_call_at)}`}
          </span>
        </div>
      ))}
      {status.sessions.length === 0 && (
        <div className="none">
          <span>
            <b>No AI is connected.</b>{" "}
            <span className="dim">{status.last ? `${status.last.client} was here ${ago(status.last.seen_at)}. It connects again when you open it.` : "Add Kodo to Claude, and it connects whenever Claude is open."}</span>
          </span>
          <button onClick={onConnect}>How to connect</button>
        </div>
      )}
      {calls.length > 0 && (
        <>
          <h3 className="label">Recent calls</h3>
          <ul className="list">
            {calls.map((c) => (
              <li key={c.id}>
                <span>
                  {c.title}
                  {c.target && <b> {c.target}</b>} <span className="mono dim">{c.tool}</span>
                </span>
                <span className="row wrap">
                  <span className="label">
                    {several && `${c.client} · `}
                    {c.duration_ms !== null && `${took(c.duration_ms)} · `}
                    {ago(c.at)}
                  </span>
                  <CallState call={c} />
                </span>
              </li>
            ))}
          </ul>
          {status.calls.length > SHOWN && (
            <button aria-expanded={all} onClick={onToggle}>
              {all ? "Show fewer" : `Show all ${status.calls.length}`}
            </button>
          )}
        </>
      )}
    </section>
  );
}

export function Connection() {
  const go = useStore((s) => s.go);
  const [all, setAll] = useState(false);
  const [, tick] = useState(0);
  const { data, error } = useMcp(50);
  // "2 min ago" keeps counting while nothing new arrives.
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 30_000);
    return () => clearInterval(t);
  }, []);
  return (
    <>
      <ErrorLine error={error} />
      {data && <ConnectionPanel status={data} all={all} onToggle={() => setAll(!all)} onConnect={() => go("settings")} />}
    </>
  );
}
