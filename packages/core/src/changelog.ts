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
  {
    id: 5,
    date: "2026-12-18",
    title: "Keeping Kodo current while you work, and handing off",
    changes: [
      "project_for_folder finds the project for the folder you're working in.",
      "get_brief gives a project's state in Markdown (in progress with notes, next, recent changes, todos) to read before starting and to hand to another tool.",
      "add_ticket_note adds a dated progress note to a ticket. Leave one when you decide something, finish a step or stop with work left.",
      "Kodo's Claude Code plugin keeps tickets and todos updated during the work; if you edited files without updating Kodo, you'll be asked once before finishing.",
    ],
    tools: ["project_for_folder", "get_brief", "add_ticket_note"],
  },
  {
    id: 6,
    date: "2026-12-18",
    title: "Folders that hold many projects",
    changes: [
      "project_for_folder no longer picks a project for a folder that holds several projects' repos, such as ~/projects. Matches come from a repo the folder is in, or a folder holding every repo of exactly one project. With no match, ask which project the work is for.",
    ],
    tools: ["project_for_folder"],
  },
  {
    id: 7,
    date: "2026-12-19",
    title: "Safe imports and one prefix per project",
    changes: [
      "create_ticket takes source_ref, where the work came from (a doc section, an issue, a branch). Creating again with the same ref returns the open ticket from before, marked existing: true, so an import can be re-run without duplicates. update_ticket can set or clear it.",
      "New projects get a prefix no other project has (a digit is added when the name's prefix is taken), and an asked-for prefix that's taken is refused.",
      "A ticket key that matches tickets in several live projects (older projects can share a prefix) is refused with their ids instead of picking one; an archived project gives way to a live one.",
    ],
    tools: ["create_ticket (source_ref)", "update_ticket (source_ref)", "add_project (prefix)"],
  },
  {
    id: 8,
    date: "2026-12-19",
    title: "Moving Kodo to another computer",
    changes: [
      "Kodo's data can move between installs: Settings → Move your data exports one JSON file and imports it on the other side, or run `kodo-mcp export > kodo.json` and `kodo-mcp import kodo.json --dry-run` in a terminal. No MCP tool does this; point the user there.",
      "An import adds to what's there and skips what it already has. Repos are found again through the allowed folders; if they live elsewhere on the new computer, `--from <old folder> --to <new folder>` (or the fields in Settings) maps them.",
    ],
  },
  {
    id: 9,
    date: "2026-12-22",
    title: "The user can see you're connected",
    changes: [
      "Kodo's top bar shows which AI clients are connected, and Activity lists your recent tool calls live: the tool, the ticket or project it was about, and whether it worked. Note text, ticket bodies and results aren't kept there.",
    ],
  },
  {
    id: 10,
    date: "2026-12-29",
    title: "Working with fujin and gnom",
    changes: [
      "When fujin or gnom is on this computer, Kodo's instructions say how to use them with Kodo: fujin fixes the advisories Kodo lists, and gnom measures the disk space a project takes. You do the work through each app's own tools; Kodo never calls them.",
    ],
  },
  {
    id: 11,
    date: "2027-01-02",
    title: "Kodo updates itself",
    changes: [
      "The desktop app finds new versions on its own, when it opens and every 4 hours, and installs them from Settings → Updates. When the user wants a newer Kodo, point them there instead of a manual build. You can't start an update. After one, they restart their AI client so it runs the new Kodo.",
    ],
  },
  {
    id: 12,
    date: "2027-01-02",
    title: "Descriptions on cards, and todos that open",
    changes: [
      "Todo and ticket cards show the first two lines of their description, and a todo now opens to show and edit all of it. The user sees the `notes` you give add_todo, so put the steps, links and amounts there instead of squeezing them into the title.",
    ],
    tools: ["add_todo (notes)", "update_todo (notes)"],
  },
];

export const LATEST_CHANGE = CHANGELOG[CHANGELOG.length - 1].id;
