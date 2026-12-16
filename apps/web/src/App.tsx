import { Bot, X } from "lucide-react";
import { useEffect } from "react";
import { subscribe } from "./api";
import { Mark } from "./components/ui";
import { Activity } from "./pages/Activity";
import { Ideas } from "./pages/Ideas";
import { Projects } from "./pages/Projects";
import { ProjectView } from "./pages/ProjectView";
import { Settings } from "./pages/Settings";
import { Todos } from "./pages/Todos";
import { useStore, type Page } from "./store";

const NAV: [Page, string][] = [
  ["projects", "Projects"],
  ["todos", "Todos"],
  ["ideas", "Ideas"],
  ["activity", "Activity"],
  ["settings", "Settings"],
];

export function App() {
  const { page, go, changed, live, setLive, claude, dismissClaude } = useStore();

  useEffect(() => {
    setLive(true);
    const stop = subscribe((e) => changed(e));
    return () => {
      stop();
      setLive(false);
    };
  }, [changed, setLive]);

  useEffect(() => {
    if (!claude) return;
    const t = setTimeout(dismissClaude, 6000);
    return () => clearTimeout(t);
  }, [claude, dismissClaude]);

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <Mark /> KODO
        </div>
        <nav className="nav" aria-label="Main">
          {NAV.map(([id, label]) => (
            <button key={id} aria-current={page === id || (id === "projects" && page === "project") ? "page" : undefined} onClick={() => go(id)}>
              {label}
            </button>
          ))}
        </nav>
        <span className="spacer" />
        <span className="live label" title="Changes, including Claude's, appear as they happen">
          <span className="mark" style={{ background: live ? "var(--accent)" : "var(--line)" }} aria-hidden="true" /> <span className="live-text">{live ? "Live" : "Offline"}</span>
        </span>
      </header>
      <main className="main">
        {page === "projects" && <Projects />}
        {page === "project" && <ProjectView />}
        {page === "todos" && <Todos />}
        {page === "ideas" && <Ideas />}
        {page === "activity" && <Activity />}
        {page === "settings" && <Settings />}
      </main>
      {claude && (
        <div className="toast" role="status">
          <Bot size={16} aria-hidden="true" /> Claude changed a {claude.entity === "external" ? "record" : claude.entity}.
          <button onClick={() => go("activity")}>See activity</button>
          <button className="icon ghost" aria-label="Dismiss" onClick={dismissClaude}>
            <X size={14} />
          </button>
        </div>
      )}
    </div>
  );
}
