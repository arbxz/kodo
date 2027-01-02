import { randomUUID } from "node:crypto";
import path from "node:path";
import { findGitRoot } from "@kodo/repo-core";
import { tx, type Db } from "./db.js";
import { KodoError } from "./errors.js";
import { between, spread } from "./position.js";

/**
 * Moving Kodo's data to another install: one JSON file with everything the
 * user made (projects, repos, boards, epics, tickets, links, todos, ideas,
 * sites and their Lighthouse runs). What Kodo can work out again is left
 * out: advisories, repo checks and the activity log. Settings stay too,
 * since allowed folders and schedules belong to the machine.
 *
 * Import adds to what is there and never overwrites: a row whose id the
 * database already holds is skipped, so importing the same file twice
 * changes nothing the second time. The file is untrusted input, so every row
 * is checked against the columns below before anything is written, and repo
 * paths go through the allowed folders like any other repo.
 */
export const EXPORT_FORMAT = 1;
/** The import route takes bodies up to this size; an export with long Lighthouse histories can be several MB. */
export const MAX_IMPORT_BYTES = 64 * 1024 * 1024;

type Row = Record<string, unknown>;
type Kind = "text" | "text?" | "int" | "int?";
/** A column: its type and, for columns later versions added, what an older file gets. */
type Spec = Record<string, Kind | [Kind, unknown]>;

const LONG = 2_000_000;
const SHORT = 100_000;

const TABLES = {
  projects: { table: "project", cols: { id: "text", name: "text", slug: "text", prefix: "text", next_number: ["int", 1], created_at: "text", archived_at: "text?", favorite: ["int", 0], last_opened_at: "text?", position: "text?" } },
  repos: { table: "repo", cols: { id: "text", path: "text", name: "text", remote: "text?", created_at: "text" } },
  project_repos: { table: "project_repo", cols: { project_id: "text", repo_id: "text", added_at: "text" } },
  columns: { table: "board_column", cols: { id: "text", board: "text", name: "text", position: "text", wip_limit: "int?" } },
  epics: { table: "epic", cols: { id: "text", project_id: "text", title: "text", summary: ["text", ""], status: ["text", "open"], position: "text", created_at: "text", archived_at: "text?" } },
  tickets: {
    table: "ticket",
    cols: {
      id: "text", project_id: "text", number: "int", title: "text", body: ["text", ""], column_id: "text", epic_id: "text?", priority: ["text", "med"],
      repo_id: "text?", branch: "text?", package: "text?", needs_you: ["int", 0], source_ref: "text?", position: "text", created_at: "text", closed_at: "text?", archived_at: "text?",
    },
  },
  ticket_links: { table: "ticket_link", cols: { from_id: "text", to_id: "text", kind: "text" } },
  todos: { table: "todo", cols: { id: "text", title: "text", notes: ["text", ""], column_id: "text", due: "text?", project_id: "text?", priority: ["text", "med"], position: "text", created_at: "text", archived_at: "text?" } },
  ideas: { table: "idea", cols: { id: "text", text: "text", tags: ["text", "[]"], project_id: "text?", promoted_to: "text?", created_at: "text", archived_at: "text?" } },
  sites: { table: "site", cols: { id: "text", project_id: "text", url: "text", label: ["text", ""], form_factor: ["text", "mobile"], created_at: "text", archived_at: "text?" } },
  site_runs: {
    table: "site_run",
    cols: {
      site_id: "text", at: "text", form_factor: "text", performance: "int?", accessibility: "int?", best_practices: "int?", seo: "int?",
      metrics: "text?", audits: "text?", error: "text?", duration_ms: "int?",
    },
  },
} satisfies Record<string, { table: string; cols: Spec }>;

type Section = keyof typeof TABLES;
const SECTIONS = Object.keys(TABLES) as Section[];

export interface KodoExport {
  kodo_export: typeof EXPORT_FORMAT;
  /** The database's schema version when exported (PRAGMA user_version). */
  schema: number;
  exported_at: string;
  projects: Row[]; repos: Row[]; project_repos: Row[]; columns: Row[]; epics: Row[]; tickets: Row[];
  ticket_links: Row[]; todos: Row[]; ideas: Row[]; sites: Row[]; site_runs: Row[];
}

/** One path prefix to swap, for repos that live somewhere else on this machine. */
export interface Remap { from: string; to: string }

export interface ImportReport {
  dry_run: boolean;
  projects: {
    added: number; already_here: number; renamed: { from: string; to: string }[];
    /** Ticket keys stay unique: a prefix another project here has gets a digit (SHOP → SHOP2). */
    prefixes: { project: string; from: string; to: string }[];
  };
  epics: number; tickets: number; links: number; todos: number; ideas: number; sites: number; site_runs: number;
  /** Rows of todos, ideas and the rest that were already here. */
  already_here: number;
  repos: {
    linked: { name: string; path: string }[];
    /** Repos not found on this machine (or not in an allowed folder). Their tickets keep no repo. */
    missing: { name: string; path: string; reason: string }[];
    /** The folder the missing repos share, to suggest as a remap's `from`. */
    missing_parent: string | null;
  };
}

export function exportData(db: Db, at: string): KodoExport {
  const all = (sql: string) => db.prepare(sql).all() as Row[];
  const schema = Number((db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version);
  return {
    kodo_export: EXPORT_FORMAT,
    schema,
    exported_at: at,
    projects: all("SELECT * FROM project ORDER BY position, lower(name)"),
    repos: all("SELECT * FROM repo ORDER BY path"),
    project_repos: all("SELECT * FROM project_repo"),
    columns: all("SELECT * FROM board_column ORDER BY board, position"),
    epics: all("SELECT * FROM epic ORDER BY project_id, position"),
    tickets: all("SELECT * FROM ticket ORDER BY project_id, number"),
    ticket_links: all("SELECT * FROM ticket_link"),
    todos: all("SELECT * FROM todo ORDER BY position"),
    ideas: all("SELECT * FROM idea ORDER BY created_at"),
    sites: all("SELECT * FROM site ORDER BY created_at"),
    site_runs: all("SELECT site_id, at, form_factor, performance, accessibility, best_practices, seo, metrics, audits, error, duration_ms FROM site_run ORDER BY id"),
  };
}

/** Check the file's shape and every row's columns; refuse the whole file on the first bad row. */
function parse(input: unknown): Record<Section, Row[]> {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new KodoError("invalid", "That isn't a Kodo export file.");
  const file = input as Row;
  if (file.kodo_export === undefined) throw new KodoError("invalid", "That isn't a Kodo export file.");
  if (file.kodo_export !== EXPORT_FORMAT) {
    throw new KodoError("invalid", `This export is format ${String(file.kodo_export)}; this Kodo reads format ${EXPORT_FORMAT}. Update Kodo and try again.`);
  }
  const out = {} as Record<Section, Row[]>;
  for (const section of SECTIONS) {
    const rows = file[section] ?? [];
    if (!Array.isArray(rows)) throw new KodoError("invalid", `${section} should be a list.`, { section });
    out[section] = rows.map((r, i) => clean(r, TABLES[section].cols, `${section}[${i}]`));
  }
  return out;
}

function clean(raw: unknown, spec: Spec, where: string): Row {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new KodoError("invalid", `${where} should be an object.`, { row: where });
  const r = raw as Row;
  const out: Row = {};
  for (const [col, s] of Object.entries(spec)) {
    const [kind, fallback] = Array.isArray(s) ? s : [s, undefined];
    let v = r[col];
    if (v === undefined && fallback !== undefined) v = fallback;
    const nullable = kind.endsWith("?");
    if (v === null || v === undefined) {
      if (!nullable) throw new KodoError("invalid", `${where}.${col} is missing.`, { row: where, field: col });
      out[col] = null;
      continue;
    }
    if (kind.startsWith("int")) {
      if (typeof v !== "number" || !Number.isSafeInteger(v)) throw new KodoError("invalid", `${where}.${col} should be a whole number.`, { row: where, field: col });
    } else {
      if (typeof v !== "string") throw new KodoError("invalid", `${where}.${col} should be text.`, { row: where, field: col });
      if (v.length > (col === "audits" || col === "metrics" ? LONG : SHORT)) throw new KodoError("invalid", `${where}.${col} is too long.`, { row: where, field: col });
      if (!nullable && kind === "text" && !v && fallback === undefined) throw new KodoError("invalid", `${where}.${col} is empty.`, { row: where, field: col });
    }
    out[col] = v;
  }
  return out;
}

function oneOf(row: Row, col: string, options: readonly string[], fallback: string): void {
  if (!options.includes(String(row[col]))) row[col] = fallback;
}

/** Split on either separator, so a file from macOS maps onto Windows and back. */
function applyRemap(p: string, remap: Remap[]): string {
  const norm = (x: string) => x.replace(/[\\/]+$/, "");
  for (const { from, to } of remap) {
    const f = norm(from);
    if (p === f || p.startsWith(f + "/") || p.startsWith(f + "\\")) {
      const rest = p.slice(f.length).split(/[\\/]+/).filter(Boolean);
      return path.join(to, ...rest);
    }
  }
  return p;
}

function commonParent(paths: string[]): string | null {
  if (!paths.length) return null;
  const split = paths.map((p) => path.posix.dirname(p.replace(/\\/g, "/")).split("/"));
  const first = split[0];
  let n = first.length;
  for (const s of split.slice(1)) {
    let i = 0;
    while (i < n && i < s.length && s[i] === first[i]) i++;
    n = i;
  }
  // In the paths' own style: applyRemap matches it against them as written.
  const out = first.slice(0, n).join(paths[0].includes("\\") ? "\\" : "/");
  return out && out !== "/" ? out : null;
}

function checkRemap(remap: unknown): Remap[] {
  if (remap === undefined || remap === null) return [];
  if (!Array.isArray(remap) || remap.length > 20) throw new KodoError("invalid", "remap should be a list of at most 20 { from, to } pairs.", { field: "remap" });
  return remap.map((m, i) => {
    const r = m as Row;
    if (!r || typeof r.from !== "string" || typeof r.to !== "string" || !r.from.trim() || !r.to.trim() || r.from.length > 1000 || r.to.length > 1000) {
      throw new KodoError("invalid", `remap[${i}] needs a from and a to folder.`, { field: "remap" });
    }
    return { from: r.from.trim(), to: r.to.trim() };
  });
}

export interface ImportContext {
  db: Db;
  /** A realpath inside an allowed folder, or a KodoError. */
  allowedPath: (p: string) => Promise<string>;
  /** Log one created row in the activity log, so undo can archive it. */
  record: (entity: "project" | "todo" | "idea", id: string, after: Row) => void;
  /** The prefix itself if no project has it, else the same with a digit. */
  freePrefix: (prefix: string) => string;
}

/**
 * Add an export's contents to this database. With dryRun, nothing is
 * written; the report says what would happen, so the app can show it first.
 */
export async function importData(ctx: ImportContext, input: unknown, opts: { dryRun?: boolean; remap?: unknown } = {}): Promise<ImportReport> {
  const data = parse(input);
  const remap = checkRemap(opts.remap);
  const { db } = ctx;
  const has = (table: string, id: string) => Boolean(db.prepare(`SELECT 1 FROM ${table} WHERE id = ?`).get(id));
  const report: ImportReport = {
    dry_run: Boolean(opts.dryRun),
    projects: { added: 0, already_here: 0, renamed: [], prefixes: [] },
    epics: 0, tickets: 0, links: 0, todos: 0, ideas: 0, sites: 0, site_runs: 0, already_here: 0,
    repos: { linked: [], missing: [], missing_parent: null },
  };

  // Repos first: finding them on disk is async, and the writes below run in one transaction.
  const repoTarget = new Map<string, { id: string; path: string; name: string; fresh: boolean } | null>();
  for (const r of data.repos) {
    const wanted = applyRemap(String(r.path), remap);
    try {
      const real = await ctx.allowedPath(wanted);
      const root = await findGitRoot(real);
      if (!root) throw new KodoError("invalid", "not a git repository");
      const existing = db.prepare("SELECT id FROM repo WHERE path = ?").get(root) as { id: string } | undefined;
      const fresh = !existing;
      const id = existing?.id ?? (has("repo", String(r.id)) ? randomUUID() : String(r.id));
      repoTarget.set(String(r.id), { id, path: root, name: fresh ? String(r.name) : path.basename(root), fresh });
      report.repos.linked.push({ name: String(r.name), path: root });
    } catch (err) {
      const reason = err instanceof KodoError ? (err.code === "path_not_allowed" ? "not inside an allowed folder" : err.code === "not_found" ? "not found on this machine" : err.message) : "could not be read";
      repoTarget.set(String(r.id), null);
      report.repos.missing.push({ name: String(r.name), path: wanted, reason });
    }
  }
  report.repos.missing_parent = commonParent(report.repos.missing.map((m) => m.path));

  const ROLLBACK = Symbol("dry run");
  try {
    tx(db, () => {
      writeAll(ctx, data, repoTarget, report, has);
      if (opts.dryRun) throw ROLLBACK;
    });
  } catch (err) {
    if (err === ROLLBACK) return report;
    if (err instanceof KodoError) throw err;
    // A constraint the checks above don't cover, such as two tickets with one number.
    throw new KodoError("invalid", `The file's rows don't fit together (${err instanceof Error ? err.message : String(err)}). Nothing was imported.`);
  }
  return report;
}

function insert(db: Db, table: string, row: Row): void {
  const cols = Object.keys(row);
  db.prepare(`INSERT INTO ${table} (${cols.join(", ")}) VALUES (${cols.map(() => "?").join(", ")})`).run(...cols.map((c) => row[c] as string | number | null));
}

function writeAll(
  ctx: ImportContext,
  data: Record<Section, Row[]>,
  repoTarget: Map<string, { id: string; path: string; name: string; fresh: boolean } | null>,
  report: ImportReport,
  has: (table: string, id: string) => boolean,
): void {
  const { db } = ctx;
  const record = report.dry_run ? () => {} : ctx.record;

  // Projects: an id already here means this file (or an earlier copy of it) was imported before.
  const newProjects = new Set<string>();
  let last = (db.prepare("SELECT max(position) AS m FROM project").get() as { m: string | null }).m;
  for (const p of [...data.projects].sort((a, b) => String(a.position ?? "").localeCompare(String(b.position ?? "")))) {
    if (has("project", String(p.id))) {
      report.projects.already_here++;
      continue;
    }
    let name = String(p.name);
    let slug = String(p.slug);
    for (let n = 1; db.prepare("SELECT 1 FROM project WHERE slug = ?").get(slug); n++) {
      name = n === 1 ? `${p.name} (imported)` : `${p.name} (imported ${n})`;
      slug = `${p.slug}-imported${n === 1 ? "" : `-${n}`}`;
    }
    if (name !== p.name) report.projects.renamed.push({ from: String(p.name), to: name });
    const prefix = ctx.freePrefix(String(p.prefix));
    if (prefix !== p.prefix) report.projects.prefixes.push({ project: name, from: String(p.prefix), to: prefix });
    last = between(last, null);
    insert(db, "project", { ...p, name, slug, prefix, position: last });
    newProjects.add(String(p.id));
    report.projects.added++;
  }

  // Board columns. A project's own board comes with it; the todo board exists already, so todos land in the column of the same name.
  const projectColumns = new Map<string, string[]>();
  for (const c of data.columns) {
    if (!newProjects.has(String(c.board)) || has("board_column", String(c.id))) continue;
    insert(db, "board_column", c);
    projectColumns.set(String(c.board), [...(projectColumns.get(String(c.board)) ?? []), String(c.id)]);
  }
  for (const id of newProjects) {
    if (!projectColumns.has(id)) {
      // A project with no columns in the file still needs a board.
      const names = ["Backlog", "Ready", "In progress", "Review", "Done"];
      const keys = spread(names.length);
      const ids = names.map((name, i) => {
        const cid = randomUUID();
        insert(db, "board_column", { id: cid, board: id, name, position: keys[i] });
        return cid;
      });
      projectColumns.set(id, ids);
    }
  }
  const todoColumns = db.prepare("SELECT id, name FROM board_column WHERE board = 'todos' ORDER BY position").all() as { id: string; name: string }[];
  const fileColumnName = new Map(data.columns.filter((c) => c.board === "todos").map((c) => [String(c.id), String(c.name).toLowerCase()]));
  const todoColumn = (fileId: string) => todoColumns.find((c) => c.name.toLowerCase() === fileColumnName.get(fileId))?.id ?? todoColumns[0].id;

  // Repos and which projects use them.
  for (const r of data.repos) {
    const t = repoTarget.get(String(r.id));
    if (!t?.fresh || has("repo", t.id)) continue;
    const users = data.project_repos.filter((pr) => pr.repo_id === r.id && newProjects.has(String(pr.project_id)));
    if (!users.length) continue;
    insert(db, "repo", { id: t.id, path: t.path, name: t.name, remote: r.remote, created_at: r.created_at });
  }
  const projectRepos = new Map<string, Set<string>>();
  for (const pr of data.project_repos) {
    const t = repoTarget.get(String(pr.repo_id));
    if (!t || !newProjects.has(String(pr.project_id))) continue;
    db.prepare("INSERT OR IGNORE INTO project_repo (project_id, repo_id, added_at) VALUES (?, ?, ?)").run(String(pr.project_id), t.id, String(pr.added_at));
    projectRepos.set(String(pr.project_id), (projectRepos.get(String(pr.project_id)) ?? new Set()).add(t.id));
  }

  const epics = new Set<string>();
  for (const e of data.epics) {
    if (!newProjects.has(String(e.project_id)) || has("epic", String(e.id))) continue;
    insert(db, "epic", e);
    epics.add(String(e.id));
    report.epics++;
  }

  const tickets = new Set<string>();
  for (const t of data.tickets) {
    const pid = String(t.project_id);
    if (!newProjects.has(pid) || has("ticket", String(t.id))) continue;
    const cols = projectColumns.get(pid) ?? [];
    const repo = t.repo_id ? repoTarget.get(String(t.repo_id)) : null;
    const repoId = repo && projectRepos.get(pid)?.has(repo.id) ? repo.id : null;
    const row = {
      ...t,
      column_id: cols.includes(String(t.column_id)) ? t.column_id : cols[0],
      epic_id: t.epic_id && epics.has(String(t.epic_id)) ? t.epic_id : null,
      repo_id: repoId,
      package: repoId ? t.package : null,
      needs_you: t.needs_you ? 1 : 0,
    };
    oneOf(row, "priority", ["low", "med", "high"], "med");
    insert(db, "ticket", row);
    tickets.add(String(t.id));
    report.tickets++;
  }
  // Numbers continue after the highest ticket, whatever next_number said.
  for (const pid of newProjects) {
    db.prepare("UPDATE project SET next_number = max(next_number, (SELECT coalesce(max(number), 0) + 1 FROM ticket WHERE project_id = ?)) WHERE id = ?").run(pid, pid);
  }

  for (const l of data.ticket_links) {
    if (!tickets.has(String(l.from_id)) || !tickets.has(String(l.to_id)) || l.from_id === l.to_id || !["blocks", "relates"].includes(String(l.kind))) continue;
    const res = db.prepare("INSERT OR IGNORE INTO ticket_link (from_id, to_id, kind) VALUES (?, ?, ?)").run(String(l.from_id), String(l.to_id), String(l.kind));
    report.links += Number(res.changes);
  }

  const knownProject = (id: unknown) => (id && (newProjects.has(String(id)) || has("project", String(id))) ? String(id) : null);
  for (const t of data.todos) {
    if (has("todo", String(t.id))) {
      report.already_here++;
      continue;
    }
    const row = { ...t, column_id: todoColumn(String(t.column_id)), project_id: knownProject(t.project_id) };
    oneOf(row, "priority", ["low", "med", "high"], "med");
    insert(db, "todo", row);
    record("todo", String(t.id), row);
    report.todos++;
  }

  for (const i of data.ideas) {
    if (has("idea", String(i.id))) {
      report.already_here++;
      continue;
    }
    let tags = "[]";
    try {
      const parsed = JSON.parse(String(i.tags)) as unknown;
      if (Array.isArray(parsed) && parsed.every((x) => typeof x === "string")) tags = JSON.stringify(parsed);
    } catch {
      // Unreadable tags become none.
    }
    const row = { ...i, tags, project_id: knownProject(i.project_id), promoted_to: i.promoted_to && (tickets.has(String(i.promoted_to)) || has("ticket", String(i.promoted_to))) ? i.promoted_to : null };
    insert(db, "idea", row);
    record("idea", String(i.id), row);
    report.ideas++;
  }

  const sites = new Set<string>();
  for (const s of data.sites) {
    if (!newProjects.has(String(s.project_id)) || has("site", String(s.id))) continue;
    const row = { ...s };
    oneOf(row, "form_factor", ["mobile", "desktop"], "mobile");
    insert(db, "site", row);
    sites.add(String(s.id));
    report.sites++;
  }
  for (const r of data.site_runs) {
    if (!sites.has(String(r.site_id))) continue;
    const row = { ...r };
    oneOf(row, "form_factor", ["mobile", "desktop"], "mobile");
    insert(db, "site_run", row);
    report.site_runs++;
  }

  // Log each project last, with its row as imported, so one undo archives it.
  for (const pid of newProjects) record("project", pid, db.prepare("SELECT * FROM project WHERE id = ?").get(pid) as Row);
}
