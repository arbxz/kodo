import os from "node:os";
import path from "node:path";
import { KodoError, type Kodo, type SiteView, type Source } from "@kodo/core";
import { req, str, type Args } from "./args.js";

const SOURCE: Source = "claude";
const SEVERITY = ["info", "low", "moderate", "high", "critical"];

export interface Ctx {
  kodo: Kodo;
  signal?: AbortSignal;
}

type Handler = (args: Args, ctx: Ctx) => unknown | Promise<unknown>;

function home(p: string): string {
  return p === "~" ? os.homedir() : p.startsWith("~/") || p.startsWith("~\\") ? path.join(os.homedir(), p.slice(2)) : p;
}

/** A write after slow work must not land if the client gave up on the call. */
function live(ctx: Ctx): void {
  if (ctx.signal?.aborted) throw new KodoError("conflict", "The call was cancelled; nothing was changed.");
}

/** Other projects that use the same repo. */
function sharedWith(k: Kodo, repoId: string, projectId: string): string[] {
  return k.projectsOf(repoId).filter((p) => p.id !== projectId).map((p) => p.name);
}

function needs(k: Kodo, id: string) {
  const n = k.needsYou(id);
  return { needs_you: n.needs_you, needs_you_because: { advisories: n.advisories, tickets: n.tickets } };
}

function projectSummary(k: Kodo, id: string) {
  const board = k.board(id);
  const last = board.columns.at(-1)?.id;
  const open = board.columns.filter((c) => c.id !== last).flatMap((c) => c.tickets);
  const sec = k.security(id);
  const advisories = sec.flatMap((s) => s.advisories);
  return {
    id: board.project.id,
    name: board.project.name,
    prefix: board.project.prefix,
    archived: board.project.archived_at !== null,
    repos: k.repos(id).map((r) => ({ id: r.id, name: r.name, path: r.path, shared_with: sharedWith(k, r.id, id) })),
    open_tickets: open.length,
    blocked: open.filter((t) => t.is_blocked).map((t) => t.key),
    advisories: Object.fromEntries(SEVERITY.map((s) => [s, advisories.filter((a) => a.severity === s).length]).filter(([, n]) => n)),
    new_advisories: advisories.filter((a) => a.is_new).length,
    ...needs(k, id),
    last_audit: sec.map((s) => s.audit?.at ?? null).sort().at(0) ?? null,
    site_health: k.siteHealth(id),
    favorite: board.project.favorite === 1,
    last_opened_at: board.project.last_opened_at,
    last_check: k.projectCheck(id),
    ...(board.project.favorite === 1 ? { top_tickets: k.topTickets(id, 3) } : {}),
  };
}

/** A site as a client reads it: scores, the change since the run before, what fails. */
function siteSummary(v: SiteView) {
  const change = v.latest && v.previous && !v.latest.error
    ? Object.fromEntries(
        Object.entries(v.latest.scores).flatMap(([c, now]) => {
          const then = v.previous?.scores[c as keyof typeof v.previous.scores];
          return typeof now === "number" && typeof then === "number" && now !== then ? [[c, now - then]] : [];
        }),
      )
    : {};
  return {
    id: v.id,
    url: v.url,
    label: v.label,
    form_factor: v.form_factor,
    checked_at: v.latest?.at ?? null,
    error: v.latest?.error ?? null,
    scores: v.latest && !v.latest.error ? v.latest.scores : null,
    change_since_previous: change,
    dropped: v.drops,
    metrics: v.latest?.metrics ?? {},
    failing_audits: (v.latest?.audits ?? []).map((a) => ({ category: a.category, id: a.id, title: a.title, score: a.score, ...(a.displayValue ? { value: a.displayValue } : {}) })),
    running: v.running,
  };
}

/** One handler per catalog entry; tools.test.ts checks the two lists match. */
export const HANDLERS: Record<string, Handler> = {
  set_favorite(a, { kodo }) {
    const p = kodo.setFavorite(req(a, "project"), a.favorite === true, SOURCE);
    return projectSummary(kodo, p.id);
  },
  move_project(a, { kodo }) {
    const p = kodo.moveProject(req(a, "project"), { before: str(a, "before"), after: str(a, "after") }, SOURCE);
    return projectSummary(kodo, p.id);
  },
  whats_new: (a, { kodo }) => kodo.whatsNew({ peek: a.peek === true }),
  list_projects: (a, { kodo }) => kodo.listProjects(a.include_archived === true).map((p) => projectSummary(kodo, p.id)),

  async get_project(a, { kodo }) {
    const p = kodo.project(req(a, "project"));
    const code = await kodo.projectCode(p.id, { fetch: a.fetch === true });
    const board = kodo.board(p.id);
    return {
      ...projectSummary(kodo, p.id),
      repos: code.map((c) => ({
        id: c.repo.id,
        name: c.repo.name,
        path: c.repo.path,
        shared_with: sharedWith(kodo, c.repo.id, p.id),
        branch: c.git?.branch ?? null,
        ahead: c.git?.ahead ?? null,
        behind: c.git?.behind ?? null,
        changed: c.git?.changed ?? null,
        untracked: c.git?.untracked ?? null,
        ci: c.ci,
        last_commit: c.commits[0] ?? null,
      })),
      epics: board.epics.map((e) => ({ id: e.id, title: e.title, status: e.status })),
      columns: board.columns.map((c) => ({ name: c.name, tickets: c.tickets.length })),
    };
  },

  get_board(a, { kodo }) {
    const p = kodo.project(req(a, "project"));
    const repo = str(a, "repo") ? kodo.findRepo(req(a, "repo")).id : undefined;
    const b = kodo.board(p.id, { epic: str(a, "epic"), priority: str(a, "priority"), repo });
    return {
      project: { id: b.project.id, name: b.project.name },
      epics: b.epics.map((e) => ({ id: e.id, title: e.title, status: e.status })),
      columns: b.columns.map((c) => ({
        name: c.name,
        wip_limit: c.wip_limit,
        tickets: c.tickets.map((t) => ({ key: t.key, title: t.title, priority: t.priority, epic: t.epic_id, repo: t.repo_id, package: t.package, needs_you: t.needs_you === 1, blocked_by: t.blocked_by, is_blocked: t.is_blocked })),
      })),
    };
  },

  project_for_folder: (a, { kodo }) => kodo.projectsForFolder(home(req(a, "path"))),
  get_brief: (a, { kodo }) => kodo.brief(req(a, "project")),
  get_ticket: (a, { kodo }) => kodo.view(kodo.ticket(req(a, "ticket"))),

  search: (a, { kodo }) => kodo.search(req(a, "query"), (a.limit as number | undefined) ?? 20),

  get_repo_status: (a, { kodo }) =>
    kodo.repoStatus(kodo.findRepo(req(a, "repo")).id, { fetch: a.fetch === true, commits: (a.commits as number | undefined) ?? 10 }),

  list_vulnerabilities(a, { kodo }) {
    const min = SEVERITY.indexOf(str(a, "min_severity") ?? "info");
    return kodo.security(req(a, "project")).map((s) => ({
      repo: s.repo.name,
      last_audit: s.audit?.at ?? null,
      audit_error: s.audit?.error ?? null,
      advisories: s.advisories.filter((v) => SEVERITY.indexOf(v.severity) >= min),
    }));
  },

  list_todos: (_a, { kodo }) => kodo.todoBoard().columns.map((c) => ({ name: c.name, todos: c.todos })),
  list_ideas: (a, { kodo }) => kodo.ideas({ project: str(a, "project"), tag: str(a, "tag") }),
  list_activity: (a, { kodo }) => kodo.listActivity((a.limit as number | undefined) ?? 20),

  create_ticket: (a, { kodo }) =>
    kodo.createTicket(
      { project: req(a, "project"), title: req(a, "title"), body: str(a, "body"), column: str(a, "column"), epic: str(a, "epic"), priority: str(a, "priority"), repo: str(a, "repo"), branch: str(a, "branch"), package: str(a, "package"), needs_you: a.needs_you as boolean | undefined, source_ref: str(a, "source_ref") },
      SOURCE,
    ),
  update_ticket(a, { kodo }) {
    const { ticket, ...patch } = a;
    return kodo.updateTicket(ticket as string, patch as Parameters<Kodo["updateTicket"]>[1], SOURCE);
  },
  add_ticket_note: (a, { kodo }) => kodo.addTicketNote(req(a, "ticket"), req(a, "note"), SOURCE),
  move_ticket: (a, { kodo }) => kodo.moveTicket(req(a, "ticket"), { column: req(a, "column"), before: str(a, "before"), after: str(a, "after") }, SOURCE),
  link_tickets(a, { kodo }) {
    kodo.link(req(a, "from"), req(a, "to"), str(a, "kind") ?? "blocks", SOURCE);
    return kodo.view(kodo.ticket(req(a, "to")));
  },
  unlink_tickets(a, { kodo }) {
    kodo.unlink(req(a, "from"), req(a, "to"), str(a, "kind") ?? "blocks", SOURCE);
    return kodo.view(kodo.ticket(req(a, "to")));
  },
  archive_ticket(a, { kodo }) {
    kodo.archiveTicket(req(a, "ticket"), a.confirm === true, SOURCE);
    return { archived: req(a, "ticket") };
  },
  create_epic: (a, { kodo }) => kodo.createEpic({ project: req(a, "project"), title: req(a, "title"), summary: str(a, "summary") }, SOURCE),
  update_epic: (a, { kodo }) => kodo.updateEpic(req(a, "epic"), { title: str(a, "title"), summary: str(a, "summary"), status: str(a, "status") }, SOURCE),

  add_todo: (a, { kodo }) => kodo.addTodo({ title: req(a, "title"), notes: str(a, "notes"), due: str(a, "due"), project: str(a, "project"), column: str(a, "column"), priority: str(a, "priority") }, SOURCE),
  update_todo(a, { kodo }) {
    const { todo, ...patch } = a;
    return kodo.updateTodo(todo as string, patch as Parameters<Kodo["updateTodo"]>[1], SOURCE);
  },
  archive_todo(a, { kodo }) {
    kodo.archiveTodo(req(a, "todo"), a.confirm === true, SOURCE);
    return { archived: req(a, "todo") };
  },
  capture_idea: (a, { kodo }) => kodo.captureIdea({ text: req(a, "text"), tags: a.tags as string[] | undefined, project: str(a, "project") }, SOURCE),
  archive_idea(a, { kodo }) {
    kodo.archiveIdea(req(a, "idea"), a.confirm === true, SOURCE);
    return { archived: req(a, "idea") };
  },

  find_repos: (a, { kodo }) => kodo.discover(home(req(a, "path"))),
  async add_project(a, ctx) {
    const repos = ((a.repos as string[] | undefined) ?? []).map(home);
    live(ctx);
    const p = await ctx.kodo.createProject({ name: req(a, "name"), prefix: str(a, "prefix"), repoPaths: repos }, SOURCE);
    return projectSummary(ctx.kodo, p.id);
  },
  async add_repos(a, ctx) {
    live(ctx);
    const added = await ctx.kodo.addRepos(req(a, "project"), (a.repos as string[]).map(home), SOURCE);
    return added.map((r) => ({ id: r.id, name: r.name, path: r.path }));
  },
  async run_audit(a, ctx) {
    const p = ctx.kodo.project(req(a, "project"));
    const runs = [];
    for (const r of ctx.kodo.repos(p.id)) {
      live(ctx);
      runs.push({ repo: r.name, ...(await ctx.kodo.runAudit(r.id)) });
    }
    return { runs, security: HANDLERS.list_vulnerabilities({ project: p.id }, ctx) };
  },

  list_site_health(a, { kodo }) {
    const p = kodo.project(req(a, "project"));
    const sites = kodo.sites(p.id).map(siteSummary);
    const site = str(a, "site");
    if (!site) return { project: p.name, health: kodo.siteHealth(p.id), sites };
    if (!sites.some((x) => x.id === site)) throw new KodoError("not_found", `${p.name} has no site ${site}.`);
    const history = kodo.siteRuns(site, (a.history as number | undefined) ?? 10).map((r) => ({ at: r.at, scores: r.error ? null : r.scores, error: r.error }));
    return { project: p.name, health: kodo.siteHealth(p.id), sites, history };
  },
  add_site(a, { kodo }) {
    const site = kodo.addSite({ project: req(a, "project"), url: req(a, "url"), label: str(a, "label"), form_factor: str(a, "form_factor") }, SOURCE);
    return { id: site.id, url: site.url, label: site.label, form_factor: site.form_factor, next: "run_site_check with this site to score it" };
  },
  remove_site(a, { kodo }) {
    kodo.removeSite(req(a, "site"), a.confirm === true, SOURCE);
    return { removed: req(a, "site") };
  },
  async run_site_check(a, ctx) {
    const site = str(a, "site");
    const project = str(a, "project");
    if (!site && !project) throw new KodoError("invalid", "run_site_check needs a project or a site.");
    const ids = site ? [ctx.kodo.site(site).id] : ctx.kodo.sites(ctx.kodo.project(project as string).id).map((x) => x.id);
    if (!ids.length) throw new KodoError("not_found", "That project checks no sites yet. Add one with add_site.");
    const out = [];
    for (const id of ids) {
      live(ctx);
      out.push(siteSummary(await ctx.kodo.runSiteCheck(id)));
    }
    return out;
  },

  undo(a, { kodo }) {
    let id = a.activity as number | undefined;
    if (id === undefined) {
      const mine = kodo.listActivity(200).find((x) => x.source === SOURCE && !x.undone_at);
      if (!mine) throw new KodoError("not_found", "Claude has no change left to undo.");
      id = mine.id;
    }
    kodo.undo(id, SOURCE);
    return { undone: id, latest: kodo.listActivity(1)[0] };
  },
};
