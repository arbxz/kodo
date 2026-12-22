# kodo — Project Reference

## 1. What it is & positioning
- **Problem it solves:** project state (tickets, todos, ideas, branches, CI, vulnerable dependencies) is spread across repos, terminals and GitHub, and Claude can't read or change it in one place.
- **ICP (who it's for):** one developer (the owner) with several projects, each one repo or a group of repos, working with Claude Desktop and Claude Code.
- **Category:** local-first developer project management with an MCP server.
- **Differentiators:** projects as groups of repos; boards next to live git, CI and advisories; Claude manages everything through MCP with undo; commits shown without personal data.
- **Honest limits:** GitHub-only CI; JS-only audits until phase 3; Windows installer first; desktop widths only.

## 2. Tech stack
| Layer | Choice | Why |
|---|---|---|
| Language / runtime | TypeScript, Node 24 (engines `>=22.18`) | Same as fujin (formerly depstorm), whose code repo-core started from |
| Repo tooling | pnpm workspace | Same as owner's other repos |
| Git / CI / audits / Lighthouse | `@kodo/repo-core`, internal (simple-git, execa, `gh`, `lighthouse`) | Started from depstorm's tested code; Kodo's own from here on |
| Storage | SQLite via built-in `node:sqlite`, one file | Relational data; no native module to build (changed from better-sqlite3, 2026-12-16) |
| Core API | Node `http` on 127.0.0.1, random port, bearer token per launch; SSE for change events | No framework needed; loopback only |
| MCP | `@modelcontextprotocol/sdk` 1.32.2 over stdio | Same version as depstorm and oriie |
| Desktop | Tauri 2, React 19, Vite, Zustand, Lucide, dnd-kit | Same shell as oriie; dnd-kit for accessible drag |
| Fonts | `@fontsource-variable/familjen-grotesk`, `@fontsource-variable/geist-mono` | oriie's, self-hosted |
| Tests | `node --test` with tsx for packages (as depstorm), vitest for the app (as oriie) | Keeps moved tests unchanged |
| Lint | oxlint | As oriie |

## 3. Repository layout
```
kodo/
  packages/repo-core/   read-only repository layer: discovery, git status, CI lookup, audits, workspace cache, Lighthouse
  packages/core/        Kodo domain: db schema + migrations, services, sanitizer, scheduler, HTTP API
  packages/mcp/         stdio MCP server; tool catalog; calls packages/core in-process on the same db
  apps/desktop/         Tauri 2 + React UI; talks to the core over loopback HTTP + SSE
  research/             phase-1 dossier
  docs/                 oriie design master copy, MCP guide
```

## 3b. repo-core and fujin
`packages/repo-core` began (2026-12-16) as a copy of depstorm's discovery, git status, CI, audit and workspace code. depstorm is now **fujin** (arbxz/fujin), a separate dependency-maintenance tool.

The owner decided on 2026-12-17 that the two stay **standalone**:
- repo-core is private to Kodo (`"private": true`) and is never published.
- fujin keeps its own copy of that code, and no fixes are mirrored between the repos.

A publish-to-npm plan was drafted and dropped (closed PRs kodo#7 and fujin#4). The reason: inside Kodo this code is a small feature, and a shared package would cost more than it saves.

## 4. Core engine / logic
- **Projects** group repos. Adding a folder runs repo-core discovery and proposes repos (all ticked); picking repos one by one lists every repo found under allowed folders.
- **Boards**: one per project plus the `todos` board. Columns ordered; cards ordered by fractional index strings so a move writes one row.
- **Dependencies**: `TicketLink(blocks)`; a ticket is blocked while any blocker is outside its board's last (Done) column. Cycles are rejected.
- **Sanitizer**: git log runs with `--format=%h%x00%s%x00%b%x00%cI` only; `sanitizeText()` replaces emails with `[email]`, `@handles` with `@[user]`, and drops trailer lines (`Signed-off-by`, `Co-Authored-By`, `Reviewed-by`, `Acked-by`, `Tested-by`, `Reported-by`, `Suggested-by`, `Helped-by`, `Cc`). CI runs are mapped to a type without actor fields.
- **Scheduler**: a daily check at 09:00 local (`check_schedule` setting), the same as the dashboard's Run checks: fetch, CI, dependency audit per repo, then Lighthouse per site, each kept so cards show the last result. A check missed while the machine slept runs once when Kodo is next up; git refresh on focus and on `.git/HEAD`/refs changes; CI poll every 2 min while a run is in progress.
- **Activity log**: every write records `{entity, before, after, source: ui|claude}`; Undo replays `before`.

## 5. Lifecycle / main flow
Open Kodo → Projects grid (health per project) → open a project → Board / Code / Security tabs. In any Claude chat: "what's blocked in kodo?", "move KODO-12 to review", "add a todo", "note an idea" → MCP tool → core → SSE event → board updates.

## 6. Data model
| Table | Purpose |
|---|---|
| `project` | id, name, slug, key prefix, favorite (pinned), position (dashboard order, fractional key), last_opened_at (view state, not undone), archived_at |
| `repo` | id, path (realpath, unique), name, remote. One row per repo however many projects use it |
| `project_repo` | project_id, repo_id, added_at. Many-to-many: a shared backend can be in several projects |
| `board_column` | id, board (project id or `todos`), name, position, wip_limit |
| `epic` | id, project_id, title, summary, status, position |
| `ticket` | id, project_id, number, title, body, column_id, epic_id, priority, repo_id, package (one monorepo package, needs repo_id), branch, needs_you (set by hand), position, created_at, closed_at, archived_at |
| `ticket_link` | from_id, to_id, kind (`blocks`, `relates`); unique pair |
| `todo` | id, title, notes, column_id, due, project_id?, priority (low/med/high), position, archived_at |
| `idea` | id, text, tags (json), project_id?, promoted_to?, created_at, archived_at |
| `advisory` | repo_id, package, severity, url, fix, first_seen, ignored_reason |
| `activity` | id, at, source, entity, entity_id, before (json), after (json) |
| `mcp_session` | id, client, version, started_at, seen_at (30 s heartbeat; stale after 90 s), ended_at, calls, last_call_at. Not exported |
| `mcp_call` | id, session_id, tool, title, target (a short label, never a body, note or URL), quiet_write, at, finished_at, duration_ms, error (code). Last 500 kept; not exported |
| `site` | id, project_id, url, label, form_factor (mobile/desktop), created_at, archived_at |
| `site_run` | id, site_id, at, form_factor, performance, accessibility, best_practices, seo (0-100, null when not scored), metrics (json), audits (json, failing only), error, duration_ms. 200 kept per site |
| `setting` | key, value (allowed folders, check schedule, you_flag; `audit:<repo>` and `check:<repo>` keep each repo's last audit and check) |
All access through prepared statements; no string-built SQL.

## 7. Routes & API
Loopback only (`127.0.0.1`), bearer token required on every route, `Host` must be `127.0.0.1:<port>`.
- `GET /projects` (pinned first; each with needs-you, site health, its last check, and for pinned ones its top three open tickets), `POST /projects`, `GET/PATCH/DELETE /projects/:id` (PATCH takes `favorite`), `POST /projects/:id/opened`, `POST /projects/:id/move` (before/after another in its group)
- `POST /projects/:id/repos`, `DELETE /projects/:id/repos/:repo` (unlink; the repo goes when no project uses it), `POST /discover` (folder → candidate repos)
- `GET /boards/:board`, `POST /tickets`, `PATCH /tickets/:id`, `POST /tickets/:id/move`, `POST/DELETE /links`
- `POST /epics`, `PATCH /epics/:id`, `POST /todos`, `PATCH /todos/:id`, `POST /ideas`, `PATCH /ideas/:id`
- `GET /projects/:id/code`, `GET /projects/:id/security`, `POST /refresh`, `POST /audit`, `POST /repos/:id/check` (fetch, CI and audit, kept as the repo's last check)
- `GET/POST /projects/:id/sites`, `POST /sites/:id/remove` (confirm), `POST /sites/:id/run`, `GET /sites/:id/runs`; `GET /projects` carries each project's site health
- `GET /activity`, `POST /activity/:id/undo`, `GET /events` (SSE)
- `GET /mcp`: connected AI clients and their latest tool calls. `/events` sends an `mcp` event when either changes
- MCP tools mirror these (see ACCEPTANCE.md §MCP and the plan doc). `whats_new` is MCP-only: Kodo's changelog (`packages/core/src/changelog.ts`), the user's edits and new advisories since the client last called it (`mcp_last_seen` setting), and suggested next steps.

## 8. Auth, plans, quotas, billing
None: single user, local. The per-launch API token is the only credential and lives in memory and in the Tauri process.

## 9. Security posture
- Loopback bind, token, Host check: blocks DNS-rebinding and other local pages.
- Paths: only realpaths under allowed folders are accepted (as oriie's `mcp/files.ts`).
- Child processes via execa with argument arrays, never a shell; `gh` with `GH_PROMPT_DISABLED=1`.
- Audits may run package managers: inherit depstorm's warning; no install scripts run.
- Tauri CSP: `default-src 'self'`, `connect-src` limited to `http://127.0.0.1:*` for the core.
- Secrets: none stored; GitHub auth stays in `gh`.
- Lighthouse runs locally with `--no-enable-error-reporting`; site URLs are http(s) only and may not carry credentials.

## 10. Deployment & operations
| | Local (dev) | Staging | Production |
|---|---|---|---|
| Host | `pnpm dev` (Vite + core) | Unsigned installer build from CI | Installer on the owner's machine |
| Keys | none | none | none |
| URL | localhost | n/a | n/a |
Release = version bump in all version files, tag, CI-built NSIS installer. Rollback = previous installer; db migrations are forward-only with a backup copy taken before each.

## 11. Configuration (env vars)
| Var | Local | Staging | Prod | Secret |
|---|---|---|---|---|
| `KODO_DATA_DIR` | `./.kodo-dev` | default | default (`%APPDATA%\kodo`, `~/.local/share/kodo`) | no |
| `KODO_LOG_LEVEL` | `debug` | `info` | `info` | no |
No secrets; `.env` is not needed.
