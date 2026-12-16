# Capstone analysis — kodo

## Recommended strategy
A local-first Tauri desktop app with one Node core that owns all data (one SQLite file) and all access to the
owner's repos. The desktop UI and an MCP stdio server are two front doors to that core, so anything Claude
changes shows on the board at once. The core reads repos and never commits, pushes or merges.

Git, CI and audit features come from depstorm, extracted into a shared package (owner decision 2026-12-16:
"New app reusing depstorm's core"). Kodo adds projects as groups of repos, boards, epics, ticket dependencies,
a general todo board, an idea scratchpad, a commit sanitizer and MCP write tools with undo.

Design follows oriie's design system (`design-system/oriie/MASTER.md`), with additions for severity, CI status
and blocked tickets that keep its one-accent rule.

## Risks
- **Drift between depstorm and repo-core** until depstorm depends on the package: keep the move mechanical (imports only) and switch depstorm in the next step, not "later".
- **better-sqlite3 is a native module**: the core runs as a Node sidecar next to Tauri, not inside the webview; CI must build it for Windows.
- **Two writers to one database** (app core and MCP server): SQLite WAL mode plus short transactions; the MCP server writes through the same service layer.

## Phases
0. Shared core: depstorm's discovery, status, audit and workspace modules as `@arbxz/repo-core`, with its tests.
1. MVP: projects, boards, epics, dependencies, todos, ideas, Code and Security tabs, sanitizer, MCP tools.
2. Pipelines per branch, idea promotion, activity log with undo.
3. Non-JS audits (OSV), Markdown export, optional GitHub Issues sync.

## Open questions for the owner (answers taken 2026-12-16, changeable)
1. "Project deps status" = ticket blockers + package health in the MVP; project-to-project links later.
2. GitHub only for CI, behind an adapter interface.
3. Tickets live in Kodo's SQLite; Markdown export is phase 3.
4. The shared core has no UI tokens; Kodo uses oriie's, depstorm keeps gnom's.
5. Windows installer first; macOS and Linux once CI builds them.
6. The commit "You" flag is off by default.
