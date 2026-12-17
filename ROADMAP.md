# kodo Roadmap

## Done — v0.0
- Positioning, research and plan (2026-12-16).

## Next (prioritized)
1. **v0.1 — Shared core (phase 0 of the plan):** `packages/repo-core` with depstorm's discovery, status, audit, workspace modules and their tests passing.
2. **v0.2 — Core domain:** SQLite schema and migrations, services for projects, repos, boards, tickets, links, todos, ideas, activity; sanitizer; loopback API with SSE.
3. **v0.3 — MCP:** stdio server with the full tool catalog over the core; e2e core-promise script.
4. **v0.4 — Desktop MVP** (shell built 2026-12-16; installers still to sign): Tauri shell, Projects grid, Board (keyboard drag), Code and Security tabs, Todos, Ideas, Add project, Settings.
5. **v0.5 — fujin (formerly depstorm) on repo-core** (2026-12-17): repo-core synced to fujin 2.1.1 and made publishable as `@arbxz/repo-core` (owner chose npm over bundling or keeping copies); fujin's PR imports it instead of its copies. Goes live once the package is first published.
6. **v0.6 — Site health dashboard** (built 2026-12-17; owner's direction, 2026-12-16): a dashboard-first home showing each project's SEO, accessibility and Lighthouse status next to tickets, CI and advisories. Runs Lighthouse (performance, accessibility, best practices, SEO) locally against a URL set per project (local preview or deployed), on demand and on the weekly schedule; stores scores per run so trends and drops show; MCP tools to read results and run checks. The audit code goes in repo-core beside the dependency audits. v0.4's Projects screen keeps room for these columns.

## Deferred (with reason)
- Pipelines per branch, idea promotion, activity view with undo UI (release 2): MVP first.
- OSV audits for Python, Rust, Go; Markdown export; GitHub Issues sync (release 3): only if wanted.
- macOS/Linux installers: Windows first, as oriie.
- Dark theme: oriie has none yet.

## Known limitations (documented, accepted)
- Site health needs Chrome and the `lighthouse` package: present with `pnpm start`; the desktop app looks for `lighthouse` on PATH (`npm i -g lighthouse`), since bundling it would add ~20 MB.
- GitHub-only CI. JS-only audits. Phone and tablet widths work (2026-12-16) but the app is designed for the desktop.
