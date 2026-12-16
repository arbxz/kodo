# kodo Roadmap

## Done — v0.0
- Positioning, research and plan (2026-12-16).

## Next (prioritized)
1. **v0.1 — Shared core (phase 0 of the plan):** `packages/repo-core` with depstorm's discovery, status, audit, workspace modules and their tests passing.
2. **v0.2 — Core domain:** SQLite schema and migrations, services for projects, repos, boards, tickets, links, todos, ideas, activity; sanitizer; loopback API with SSE.
3. **v0.3 — MCP:** stdio server with the full tool catalog over the core; e2e core-promise script.
4. **v0.4 — Desktop MVP:** Tauri shell, Projects grid, Board (keyboard drag), Code and Security tabs, Todos, Ideas, Add project, Settings.
5. **v0.5 — depstorm on repo-core:** PR in arbxz/depstorm replacing its copies with the package.

## Deferred (with reason)
- Pipelines per branch, idea promotion, activity view with undo UI (release 2): MVP first.
- OSV audits for Python, Rust, Go; Markdown export; GitHub Issues sync (release 3): only if wanted.
- macOS/Linux installers: Windows first, as oriie.
- Dark theme: oriie has none yet.

## Known limitations (documented, accepted)
- GitHub-only CI. JS-only audits. Desktop widths only (oriie's sidebar).
