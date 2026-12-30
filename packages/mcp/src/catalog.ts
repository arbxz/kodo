/**
 * The one list of Kodo's MCP tools. The server advertises exactly these, the
 * handlers module has one entry per name, and args.ts validates every call
 * against the schema here (unknown fields refused). This file imports nothing.
 */

export type JsonType = "string" | "integer" | "boolean" | "array";

export interface Field {
  type: JsonType;
  description: string;
  enum?: string[];
  maxLength?: number;
  minimum?: number;
  maximum?: number;
  /** Only for arrays: every item is a string. */
  items?: { type: "string"; maxLength?: number };
  maxItems?: number;
  /** Accept null as well, meaning "clear this". */
  nullable?: boolean;
}

export interface ToolDef {
  name: string;
  title: string;
  description: string;
  inputSchema: {
    type: "object";
    properties: Record<string, Field>;
    required?: string[];
    additionalProperties: false;
  };
  annotations: { readOnlyHint: boolean; destructiveHint: boolean; idempotentHint: boolean; openWorldHint: boolean };
}

const READ = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
const WRITE = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false };
const ARCHIVE = { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false };
/** Reads that reach the network (git fetch, GitHub, the npm registry). */
const NETWORK = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true };

const project: Field = { type: "string", maxLength: 200, description: "A project's name, slug or id, as list_projects gives them." };
const ticket: Field = { type: "string", maxLength: 80, description: "A ticket's key (KODO-12) or id." };
const column: Field = { type: "string", maxLength: 80, description: "A column's name (case-insensitive) or id." };
const confirm: Field = { type: "boolean", description: "Must be true. Archived items are hidden, kept 30 days, and undo brings them back." };
const priority: Field = { type: "string", enum: ["low", "med", "high"], description: "Ticket priority." };
const sourceRef: Field = { type: "string", maxLength: 300, description: "Where the work came from, as a stable key: a doc section (doc:ROADMAP.md#A1), an issue or PR (github:owner/repo#12), a branch (git:repo/branch). Give it when importing: a second create with the same source_ref returns the open ticket made the first time (existing: true) instead of a duplicate." };
const path: Field = { type: "string", maxLength: 1000, description: "A full path to a folder; ~ is the home folder. It must be inside a folder the user allowed in Kodo's settings." };

function tool(name: string, title: string, description: string, annotations: ToolDef["annotations"], properties: Record<string, Field> = {}, required: string[] = []): ToolDef {
  return { name, title, description, annotations, inputSchema: { type: "object", properties, ...(required.length ? { required } : {}), additionalProperties: false } };
}

export const TOOLS: ToolDef[] = [
  // ----- reading -----
  tool("whats_new", "What's new", "Call this first in a session. What changed since you last called it: new Kodo features and tools, the user's own edits in the app (tickets moved, todos added, projects pinned), new critical or high advisories, and suggested next steps from the current state, each with the tool to start with. Suggestions are for you to offer the user, not to act on unasked. It then counts as seen, unless peek is true.", READ, {
    peek: { type: "boolean", description: "true to look without marking it seen." },
  }),
  tool("list_projects", "List projects", "Every project with its repos, open ticket counts, blocked tickets, advisory counts and needs_you: true when a repo has a critical or high advisory or an open ticket is flagged needs_you (needs_you_because says which), favorites first with their top three open tickets by priority, when each was last opened and its last check (the daily one or Run checks). Start here, after whats_new.", READ, {
    include_archived: { type: "boolean", description: "Include archived projects." },
  }),
  tool("set_favorite", "Star a project", "Star a project (favorite: true) so the dashboard lists it first with its top three tickets, or unstar it. Undo puts it back.", WRITE, {
    project,
    favorite: { type: "boolean", description: "true to star, false to unstar." },
  }, ["project", "favorite"]),
  tool("move_project", "Reorder a project", "Move a project before or after another on the dashboard, or last with neither. Pinned projects are ordered among themselves, the rest among themselves. Undo puts it back.", WRITE, {
    project,
    before: { ...project, description: "Put it just before this project." },
    after: { ...project, description: "Put it just after this project." },
  }, ["project"]),
  tool("get_project", "Get a project", "One project: its repos with branch, ahead/behind, changed files and the latest CI run, plus epics and ticket counts per column. Reads local git only, unless fetch is true.", NETWORK, {
    project,
    fetch: { type: "boolean", description: "Run git fetch on each repo first (network). Default false." },
  }, ["project"]),
  tool("get_board", "Get a board", "A project's board: columns in order, each with its tickets (key, title, priority, epic, blockers).", READ, {
    project,
    epic: { type: "string", maxLength: 80, description: "Only tickets in this epic (id)." },
    priority,
    repo: { type: "string", maxLength: 200, description: "Only tickets scoped to this repo (id or name)." },
  }, ["project"]),
  tool("project_for_folder", "Find a folder's project", "Which Kodo project a folder belongs to: pass the folder you are working in (your working directory). Projects with a repo the folder is inside come first (relation: inside); if none, projects with repos under it (relation: contains). An empty list means Kodo doesn't track it: offer add_project.", READ, {
    path: { type: "string", maxLength: 4096, description: "A full path to the folder you are working in." },
  }, ["path"]),
  tool("get_brief", "Get a handoff brief", "A project's state in Markdown, for picking the work up: repos and their last check, what needs the user, tickets in progress with their bodies and notes, what's next, recent done, epics, the user's todos and ideas for it, and recent changes by the user and by AI. Read it before starting work on a project, and give it to the user when they want to move the work to another tool.", READ, { project }, ["project"]),
  tool("get_ticket", "Get a ticket", "One ticket with its body, epic, links and the repo and branch it is scoped to.", READ, { ticket }, ["ticket"]),
  tool("search", "Search", "Search open tickets, todos and ideas by text.", READ, {
    query: { type: "string", maxLength: 200, description: "Text to look for." },
    limit: { type: "integer", minimum: 1, maximum: 100, description: "At most this many results. Default 20." },
  }, ["query"]),
  tool("get_repo_status", "Get repo status", "One repo's git state, CI for its branch and recent commits (hash, subject, date; authors are never included).", NETWORK, {
    repo: { type: "string", maxLength: 200, description: "A repo's id, or its name when unique." },
    commits: { type: "integer", minimum: 0, maximum: 50, description: "How many recent commits. Default 10." },
    fetch: { type: "boolean", description: "Run git fetch first (network). Default false." },
  }, ["repo"]),
  tool("list_vulnerabilities", "List vulnerabilities", "Dependency advisories per repo from the last audit, newest-first, with which are new since the audit before. Use run_audit to refresh.", READ, {
    project,
    min_severity: { type: "string", enum: ["low", "moderate", "high", "critical"], description: "Leave out advisories below this severity." },
  }, ["project"]),
  tool("list_todos", "List todos", "The personal todo board: To do, Doing, Done.", READ),
  tool("list_ideas", "List ideas", "Captured ideas, newest first.", READ, {
    project: { ...project, description: "Only ideas tied to this project." },
    tag: { type: "string", maxLength: 40, description: "Only ideas with this tag." },
  }),
  tool("list_activity", "List recent changes", "The change log, newest first, with who made each change (ui or claude). Use an entry's id with undo.", READ, {
    limit: { type: "integer", minimum: 1, maximum: 200, description: "Default 20." },
  }),

  // ----- tickets and epics -----
  tool("create_ticket", "Create a ticket", "Create a ticket in a project, in the first column unless one is named. With source_ref, creating twice is safe: the open ticket with that ref comes back with existing: true and nothing changes.", WRITE, {
    project,
    title: { type: "string", maxLength: 200, description: "One line." },
    body: { type: "string", maxLength: 20000, description: "Markdown." },
    column,
    epic: { type: "string", maxLength: 80, description: "Epic id." },
    priority,
    repo: { type: "string", maxLength: 200, description: "Scope to one of the project's repos (id or name)." },
    branch: { type: "string", maxLength: 250, description: "The branch the work is on." },
    package: { type: "string", maxLength: 214, description: "One package inside the repo (a monorepo workspace member), by its package.json name. Needs repo." },
    needs_you: { type: "boolean", description: "Flag it for the owner's attention. Only when the owner asked, or something truly needs their decision." },
    source_ref: sourceRef,
  }, ["project", "title"]),
  tool("update_ticket", "Update a ticket", "Change a ticket's title, body, epic, priority, repo or branch. Pass null to clear epic, repo or branch.", WRITE, {
    ticket,
    title: { type: "string", maxLength: 200, description: "One line." },
    body: { type: "string", maxLength: 20000, description: "Markdown." },
    epic: { type: "string", maxLength: 80, nullable: true, description: "Epic id, or null." },
    priority,
    repo: { type: "string", maxLength: 200, nullable: true, description: "Repo id or name, or null." },
    branch: { type: "string", maxLength: 250, nullable: true, description: "Branch, or null." },
    package: { type: "string", maxLength: 214, nullable: true, description: "Package name inside the ticket's repo, or null." },
    needs_you: { type: "boolean", description: "Set or clear the owner's needs-you flag." },
    source_ref: { ...sourceRef, nullable: true, description: "Where the work came from (see create_ticket), or null to clear it. Refused if another open ticket in the project has it." },
  }, ["ticket"]),
  tool("add_ticket_note", "Add a note to a ticket", "Add a dated line under ## Notes in a ticket's body: progress, a decision and why, what's left or what blocked you. Notes are how the next session, or another AI tool, picks up where you stopped. One or two sentences; no secrets.", WRITE, {
    ticket,
    note: { type: "string", maxLength: 2000, description: "One or two sentences." },
  }, ["ticket", "note"]),
  tool("move_ticket", "Move a ticket", "Move a ticket to a column, optionally before or after another ticket there. Moving into the last column is refused while a ticket that blocks it isn't done.", WRITE, {
    ticket,
    column,
    before: { ...ticket, description: "Place it just above this ticket." },
    after: { ...ticket, description: "Place it just below this ticket." },
  }, ["ticket", "column"]),
  tool("link_tickets", "Link tickets", "Record that one ticket blocks another, or that two relate. A link that would make a cycle of blocks is refused.", WRITE, {
    from: { ...ticket, description: "The blocking ticket (for blocks)." },
    to: { ...ticket, description: "The blocked ticket (for blocks)." },
    kind: { type: "string", enum: ["blocks", "relates"], description: "Default blocks." },
  }, ["from", "to"]),
  tool("unlink_tickets", "Unlink tickets", "Remove a link made with link_tickets.", WRITE, {
    from: ticket,
    to: ticket,
    kind: { type: "string", enum: ["blocks", "relates"], description: "Default blocks." },
  }, ["from", "to"]),
  tool("archive_ticket", "Archive a ticket", "Hide a ticket. Needs confirm: true; undo brings it back.", ARCHIVE, { ticket, confirm }, ["ticket", "confirm"]),
  tool("create_epic", "Create an epic", "Create an epic in a project.", WRITE, {
    project,
    title: { type: "string", maxLength: 200, description: "One line." },
    summary: { type: "string", maxLength: 5000, description: "Markdown." },
  }, ["project", "title"]),
  tool("update_epic", "Update an epic", "Change an epic's title, summary or status.", WRITE, {
    epic: { type: "string", maxLength: 80, description: "Epic id." },
    title: { type: "string", maxLength: 200, description: "One line." },
    summary: { type: "string", maxLength: 5000, description: "Markdown." },
    status: { type: "string", enum: ["open", "done"], description: "Epic status." },
  }, ["epic"]),

  // ----- todos and ideas -----
  tool("add_todo", "Add a todo", "Add a personal todo, optionally tied to a project.", WRITE, {
    title: { type: "string", maxLength: 200, description: "One line." },
    notes: { type: "string", maxLength: 5000, description: "Description: steps, links, amounts. The card shows its start; opening the todo shows all of it." },
    due: { type: "string", maxLength: 10, description: "Due date, YYYY-MM-DD." },
    project: { ...project, description: "Tie it to this project." },
    column: { ...column, description: "To do (default), Doing or Done." },
    priority: { ...priority, description: "low, med (default) or high." },
  }, ["title"]),
  tool("update_todo", "Update a todo", "Change a todo or move it between To do, Doing and Done.", WRITE, {
    todo: { type: "string", maxLength: 80, description: "Todo id." },
    title: { type: "string", maxLength: 200, description: "One line." },
    notes: { type: "string", maxLength: 5000, description: "Description. Replaces the one there." },
    due: { type: "string", maxLength: 10, nullable: true, description: "YYYY-MM-DD, or null." },
    column: { ...column, description: "To do, Doing or Done." },
    priority: { ...priority, description: "low, med or high." },
    project: { ...project, nullable: true, description: "Tie it to this project, or null to untie it." },
  }, ["todo"]),
  tool("archive_todo", "Archive a todo", "Hide a todo. Needs confirm: true.", ARCHIVE, {
    todo: { type: "string", maxLength: 80, description: "Todo id." },
    confirm,
  }, ["todo", "confirm"]),
  tool("capture_idea", "Capture an idea", "Note an idea in the scratchpad, as written.", WRITE, {
    text: { type: "string", maxLength: 10000, description: "The idea." },
    tags: { type: "array", items: { type: "string", maxLength: 40 }, maxItems: 20, description: "Tags." },
    project: { ...project, description: "Tie it to this project." },
  }, ["text"]),
  tool("archive_idea", "Archive an idea", "Hide an idea. Needs confirm: true.", ARCHIVE, {
    idea: { type: "string", maxLength: 80, description: "Idea id." },
    confirm,
  }, ["idea", "confirm"]),

  // ----- projects -----
  tool("find_repos", "Find repos in a folder", "List git repos under a folder (it must be allowed in Kodo's settings), with the projects each is already in.", READ, { path }, ["path"]),
  tool("add_project", "Add a project", "Create a project from one or more repo folders. A repo can be in several projects (a shared backend, say); its git state and advisories are shared.", WRITE, {
    name: { type: "string", maxLength: 80, description: "Project name." },
    prefix: { type: "string", maxLength: 6, description: "Ticket key prefix, up to 6 letters or digits, not used by another project. Default from the name, with a digit added if another project has it." },
    repos: { type: "array", items: { type: "string", maxLength: 1000 }, maxItems: 50, description: "Repo folder paths." },
  }, ["name"]),
  tool("add_repos", "Add repos to a project", "Add repo folders to an existing project.", WRITE, {
    project,
    repos: { type: "array", items: { type: "string", maxLength: 1000 }, maxItems: 50, description: "Repo folder paths." },
  }, ["project", "repos"]),
  tool("run_audit", "Run a dependency audit", "Audit a project's repos with their package manager (network: the npm registry) and store the advisories. Takes a while on big repos.", NETWORK, {
    project,
  }, ["project"]),

  // ----- site health -----
  tool("list_site_health", "List site health", "Lighthouse scores (performance, accessibility, best practices, SEO, 0-100) for each site a project checks, with the change since the run before, categories that dropped, the failing audits and the main metrics. A run that could not load the page has an error and no scores. Name a site to get its run history as well.", READ, {
    project,
    site: { type: "string", maxLength: 80, description: "A site id from this list: adds its last runs, newest first." },
    history: { type: "integer", minimum: 1, maximum: 100, description: "How many runs of history with site. Default 10." },
  }, ["project"]),
  tool("add_site", "Add a site to check", "Have Kodo check a URL with Lighthouse for a project: a local preview (http://localhost:3000) or a deployed site. http or https only, no user name or password in it.", WRITE, {
    project,
    url: { type: "string", maxLength: 2048, description: "The page to check." },
    label: { type: "string", maxLength: 80, description: "A short name, like Preview or Production." },
    form_factor: { type: "string", enum: ["mobile", "desktop"], description: "Lighthouse's mobile or desktop settings. Default mobile." },
  }, ["project", "url"]),
  tool("remove_site", "Stop checking a site", "Stop checking a site. Its past runs are kept and undo brings it back. Needs confirm: true.", ARCHIVE, {
    site: { type: "string", maxLength: 80, description: "Site id from list_site_health." },
    confirm,
  }, ["site", "confirm"]),
  tool("run_site_check", "Run Lighthouse", "Run Lighthouse on this machine, in a headless Chrome, against one site or every site of a project, and store the scores. It loads the page like a browser would (network). About 10-30 seconds per site; runs queue one at a time.", NETWORK, {
    project: { ...project, description: "Check every site of this project." },
    site: { type: "string", maxLength: 80, description: "Check only this site (id from list_site_health)." },
  }),
  tool("undo", "Undo a change", "Put back what a change in list_activity replaced. With no id, undoes Claude's latest change that isn't undone yet.", WRITE, {
    activity: { type: "integer", minimum: 1, description: "Activity id from list_activity." },
  }),
];

export const TOOL_NAMES = TOOLS.map((t) => t.name);

/** Tools that store results without an activity row, so the app refreshes when they finish. */
export const QUIET_WRITES = new Set(["run_audit", "run_site_check"]);
