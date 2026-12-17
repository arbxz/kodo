/**
 * What changed in Kodo itself, newest last. An AI connected over MCP reads
 * the entries it hasn't seen through `whats_new`, so it knows what it can
 * now do for the user. Add an entry with every change a client should know
 * about; `id` only ever grows.
 */
export interface KodoChange {
  id: number;
  date: string;
  title: string;
  changes: string[];
  /** MCP tools added or changed, so a client knows what to try. */
  tools?: string[];
}

export const CHANGELOG: KodoChange[] = [
  {
    id: 1,
    date: "2026-12-16",
    title: "Kodo v0.4: the desktop app",
    changes: ["Projects, boards with blocking links, todos, ideas, git and CI status and dependency advisories, in a desktop window around the same core the MCP server uses."],
  },
  {
    id: 2,
    date: "2026-12-17",
    title: "Site health (v0.6)",
    changes: ["Lighthouse scores (performance, accessibility, best practices, SEO) per project site, with drops since the run before."],
    tools: ["list_site_health", "add_site", "remove_site", "run_site_check"],
  },
  {
    id: 3,
    date: "2026-12-17",
    title: "Pins, todo priority and daily checks (v0.7)",
    changes: [
      "Projects can be pinned: they sit in their own row with their three most pressing open tickets.",
      "Each project records when it was last opened.",
      "Todos have a priority (low, med, high) and can be tied to a project.",
      "Every check (git fetch, CI, dependency audit, Lighthouse) runs on its own each day at 09:00; each project keeps its last check.",
      "Projects can be put in any order on the dashboard.",
    ],
    tools: ["set_favorite", "move_project", "add_todo (priority)", "update_todo (priority, project)", "list_projects (favorite, top_tickets, last_check)"],
  },
  {
    id: 4,
    date: "2026-12-17",
    title: "What's new for AI clients",
    changes: ["whats_new tells a connected AI what changed in Kodo and in the user's projects since its last visit, with suggested next steps."],
    tools: ["whats_new"],
  },
];

export const LATEST_CHANGE = CHANGELOG[CHANGELOG.length - 1].id;
