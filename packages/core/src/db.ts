import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";

/**
 * One SQLite file holds everything Kodo owns. node:sqlite (built into Node)
 * avoids a native module, so the core runs as a plain Node sidecar.
 * Every statement is prepared with parameters; no SQL is built from input.
 */
export type Db = DatabaseSync;

const MIGRATIONS: string[] = [
  `
  CREATE TABLE project (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    slug TEXT NOT NULL UNIQUE,
    prefix TEXT NOT NULL,
    next_number INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    archived_at TEXT
  );
  CREATE TABLE repo (
    id TEXT PRIMARY KEY,
    path TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    remote TEXT,
    created_at TEXT NOT NULL
  );
  -- A repo can serve several projects (a shared backend, say). Git state and
  -- advisories belong to the repo, so they are read and audited once.
  CREATE TABLE project_repo (
    project_id TEXT NOT NULL REFERENCES project(id),
    repo_id TEXT NOT NULL REFERENCES repo(id),
    added_at TEXT NOT NULL,
    PRIMARY KEY (project_id, repo_id)
  );
  CREATE INDEX project_repo_by_repo ON project_repo(repo_id);
  CREATE TABLE board_column (
    id TEXT PRIMARY KEY,
    board TEXT NOT NULL,
    name TEXT NOT NULL,
    position TEXT NOT NULL,
    wip_limit INTEGER
  );
  CREATE INDEX board_column_board ON board_column(board, position);
  CREATE TABLE epic (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL REFERENCES project(id),
    title TEXT NOT NULL,
    summary TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'open',
    position TEXT NOT NULL,
    created_at TEXT NOT NULL,
    archived_at TEXT
  );
  CREATE TABLE ticket (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL REFERENCES project(id),
    number INTEGER NOT NULL,
    title TEXT NOT NULL,
    body TEXT NOT NULL DEFAULT '',
    column_id TEXT NOT NULL REFERENCES board_column(id),
    epic_id TEXT REFERENCES epic(id),
    priority TEXT NOT NULL DEFAULT 'med',
    repo_id TEXT REFERENCES repo(id),
    branch TEXT,
    position TEXT NOT NULL,
    created_at TEXT NOT NULL,
    closed_at TEXT,
    archived_at TEXT,
    UNIQUE (project_id, number)
  );
  CREATE TABLE ticket_link (
    from_id TEXT NOT NULL REFERENCES ticket(id),
    to_id TEXT NOT NULL REFERENCES ticket(id),
    kind TEXT NOT NULL,
    PRIMARY KEY (from_id, to_id, kind)
  );
  CREATE TABLE todo (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    notes TEXT NOT NULL DEFAULT '',
    column_id TEXT NOT NULL REFERENCES board_column(id),
    due TEXT,
    project_id TEXT REFERENCES project(id),
    position TEXT NOT NULL,
    created_at TEXT NOT NULL,
    archived_at TEXT
  );
  CREATE TABLE idea (
    id TEXT PRIMARY KEY,
    text TEXT NOT NULL,
    tags TEXT NOT NULL DEFAULT '[]',
    project_id TEXT REFERENCES project(id),
    promoted_to TEXT,
    created_at TEXT NOT NULL,
    archived_at TEXT
  );
  CREATE TABLE advisory (
    repo_id TEXT NOT NULL REFERENCES repo(id),
    package TEXT NOT NULL,
    severity TEXT NOT NULL,
    title TEXT NOT NULL DEFAULT '',
    url TEXT,
    fix TEXT,
    first_seen TEXT NOT NULL,
    last_seen TEXT NOT NULL,
    PRIMARY KEY (repo_id, package, title)
  );
  CREATE TABLE activity (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    at TEXT NOT NULL,
    source TEXT NOT NULL,
    entity TEXT NOT NULL,
    entity_id TEXT NOT NULL,
    before TEXT,
    after TEXT,
    undone_at TEXT
  );
  CREATE TABLE setting (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
  `,
  // 2: a ticket can name one package inside its repo (monorepos), and can be
  // flagged "needs you" by hand.
  `
  ALTER TABLE ticket ADD COLUMN package TEXT;
  ALTER TABLE ticket ADD COLUMN needs_you INTEGER NOT NULL DEFAULT 0;
  `,
  // 3: site health. A project names the sites it serves (a local preview or a
  // deployed URL); every Lighthouse run keeps its four scores, so drops show.
  `
  CREATE TABLE site (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL REFERENCES project(id),
    url TEXT NOT NULL,
    label TEXT NOT NULL DEFAULT '',
    form_factor TEXT NOT NULL DEFAULT 'mobile',
    created_at TEXT NOT NULL,
    archived_at TEXT
  );
  CREATE TABLE site_run (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    site_id TEXT NOT NULL REFERENCES site(id),
    at TEXT NOT NULL,
    form_factor TEXT NOT NULL,
    performance INTEGER,
    accessibility INTEGER,
    best_practices INTEGER,
    seo INTEGER,
    metrics TEXT,
    audits TEXT,
    error TEXT,
    duration_ms INTEGER
  );
  CREATE INDEX site_run_by_site ON site_run (site_id, id);
  `,
  // 4: favourite projects and when each was last opened (view state, not
  // undone), and a priority on todos like the one tickets have.
  `
  ALTER TABLE project ADD COLUMN favorite INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE project ADD COLUMN last_opened_at TEXT;
  ALTER TABLE todo ADD COLUMN priority TEXT NOT NULL DEFAULT 'med';
  `,
  // 5: projects can be put in any order on the dashboard. Kodo seeds the
  // positions of existing projects, alphabetically, when it opens the file.
  `
  ALTER TABLE project ADD COLUMN position TEXT;
  `,
  // 6: a ticket can name where it came from (a roadmap section, an issue, a
  // branch), so an import that runs twice finds the ticket it made before.
  `
  ALTER TABLE ticket ADD COLUMN source_ref TEXT;
  CREATE INDEX ticket_by_source_ref ON ticket (project_id, source_ref);
  `,
  // 7: which AI clients are connected over MCP and what they call (mcp-log.ts).
  `
  CREATE TABLE mcp_session (
    id TEXT PRIMARY KEY,
    client TEXT NOT NULL,
    version TEXT,
    started_at TEXT NOT NULL,
    seen_at TEXT NOT NULL,
    ended_at TEXT,
    calls INTEGER NOT NULL DEFAULT 0,
    last_call_at TEXT
  );
  CREATE TABLE mcp_call (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id TEXT NOT NULL REFERENCES mcp_session(id),
    tool TEXT NOT NULL,
    title TEXT NOT NULL,
    target TEXT,
    quiet_write INTEGER NOT NULL DEFAULT 0,
    at TEXT NOT NULL,
    finished_at TEXT,
    duration_ms INTEGER,
    error TEXT
  );
  CREATE INDEX mcp_call_by_session ON mcp_call (session_id);
  `,
];

export function openDb(file: string): Db {
  if (file !== ":memory:") fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec("PRAGMA foreign_keys = ON;");
  if (file !== ":memory:") db.exec("PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;");
  migrate(db);
  return db;
}

function migrate(db: Db): void {
  const version = Number((db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version);
  for (let v = version; v < MIGRATIONS.length; v++) {
    db.exec("BEGIN");
    try {
      db.exec(MIGRATIONS[v]);
      db.exec(`PRAGMA user_version = ${v + 1}`);
      db.exec("COMMIT");
    } catch (err) {
      db.exec("ROLLBACK");
      throw err;
    }
  }
}

/** Run fn in one transaction; nested calls join the outer one. */
export function tx<T>(db: Db, fn: () => T): T {
  if (db.isTransaction) return fn();
  db.exec("BEGIN IMMEDIATE");
  try {
    const out = fn();
    db.exec("COMMIT");
    return out;
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
}
