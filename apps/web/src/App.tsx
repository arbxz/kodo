import { useEffect, useRef } from "react";
import { subscribe } from "./api";
import { ConnectionChip } from "./components/Connection";
import { Notices } from "./components/Notices";
import { UpdateNotice } from "./components/Updates";
import { Activity } from "./pages/Activity";
import { Ideas } from "./pages/Ideas";
import { Projects } from "./pages/Projects";
import { ProjectView } from "./pages/ProjectView";
import { Settings } from "./pages/Settings";
import { Todos } from "./pages/Todos";
import { useStore, type Page } from "./store";
import { useUpdates } from "./updates";

const NAV: [Page, string][] = [
  ["projects", "Projects"],
  ["todos", "Todos"],
  ["ideas", "Ideas"],
  ["activity", "Activity"],
  ["settings", "Settings"],
];

const TITLES: Record<Page, string> = { projects: "Projects", project: "Project", todos: "Todos", ideas: "Ideas", activity: "Activity", settings: "Settings" };

export function App() {
  const { page, projectId, go, changed, live, setLive, announcement } = useStore();
  const main = useRef<HTMLElement>(null);
  const first = useRef(true);
  // A new page is a new place: name it in the tab title and move focus to its heading,
  // so a screen reader says where you are and Tab starts from the top of it.
  useEffect(() => {
    document.title = `${TITLES[page]} · Kodo`;
    if (first.current) {
      first.current = false;
      return;
    }
    const id = requestAnimationFrame(() => {
      const h = main.current?.querySelector<HTMLElement>("h1");
      if (h) {
        h.tabIndex = -1;
        h.focus({ preventScroll: true });
      }
    });
    return () => cancelAnimationFrame(id);
  }, [page, projectId]);

  useEffect(() => {
    setLive(true);
    const stop = subscribe((e) => changed(e));
    return () => {
      stop();
      setLive(false);
    };
  }, [changed, setLive]);

  useEffect(() => void useUpdates.getState().start(), []);

  return (
    <div className="app">
      <a className="skip" href="#main">
        Skip to content
      </a>
      <header className="topbar" data-window-titlebar>
        <div className="brand">
          <img className="logo" src="/logo.png" alt="" width="28" height="28" /> KODO
        </div>
        <nav className="nav" aria-label="Main">
          {NAV.map(([id, label]) => (
            <button key={id} aria-current={page === id || (id === "projects" && page === "project") ? "page" : undefined} onClick={() => go(id)}>
              {label}
            </button>
          ))}
        </nav>
        <span className="spacer" />
        <ConnectionChip />
        <span className="live label" title="Changes, including Claude's, appear as they happen" role="status">
          <span className="mark" style={{ background: live ? "var(--accent)" : "var(--line)" }} aria-hidden="true" /> <span className="live-text">{live ? "Live" : "Offline"}</span>
        </span>
      </header>
      <UpdateNotice />
      <main className="main" id="main" ref={main} tabIndex={-1}>
        {page === "projects" && <Projects />}
        {page === "project" && <ProjectView />}
        {page === "todos" && <Todos />}
        {page === "ideas" && <Ideas />}
        {page === "activity" && <Activity />}
        {page === "settings" && <Settings />}
      </main>
      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {announcement}
      </div>
      <Notices />
    </div>
  );
}
