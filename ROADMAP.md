# kodo Roadmap

## Done — v0.0
- Positioning, research and plan (2026-12-16).

## Next (prioritized)
1. **v0.1 — Shared core (phase 0 of the plan):** `packages/repo-core` with depstorm's discovery, status, audit, workspace modules and their tests passing.
2. **v0.2 — Core domain:** SQLite schema and migrations, services for projects, repos, boards, tickets, links, todos, ideas, activity; sanitizer; loopback API with SSE.
3. **v0.3 — MCP:** stdio server with the full tool catalog over the core; e2e core-promise script.
4. **v0.4 — Desktop MVP** (shell built 2026-12-16; installers still to sign): Tauri shell, Projects grid, Board (keyboard drag), Code and Security tabs, Todos, Ideas, Add project, Settings.
5. **v0.6 — Site health dashboard** (built 2026-12-17; owner's direction, 2026-12-16): a dashboard-first home showing each project's SEO, accessibility and Lighthouse status next to tickets, CI and advisories. Runs Lighthouse (performance, accessibility, best practices, SEO) locally against a URL set per project (local preview or deployed), on demand and on the daily check; stores scores per run so trends and drops show; MCP tools to read results and run checks. The audit code goes in repo-core beside the dependency audits. v0.4's Projects screen keeps room for these columns.
6. **v0.7 — Dashboard pins and daily checks** (built 2026-12-17, owner's request): pin projects with a pin icon (pinned cards sit in their own row and show their top three open tickets by priority), projects reordered by drag or keyboard, when each was last opened, a priority and project on todos, the drag fix past the last column, and every check run daily at 09:00 with the result kept on each card.
7. **v0.8 — What's new for AI clients** (built 2026-12-17, owner's request): `packages/core/src/changelog.ts` lists Kodo's own changes; MCP `whats_new` gives a connected AI what changed since its last visit (Kodo features, the user's edits, new advisories) and suggested next steps; the server's greeting tells it to call it first.
8. **v0.9 — Claude Code plugin and handoff** (built 2026-12-18, owner's request): `plugin/` keeps Kodo current while Claude works (skill, session-start and stop hooks) and installs from this repo's marketplace; MCP `project_for_folder`, `get_brief`, `add_ticket_note`; **Copy brief for AI** on the project page hands a project's context to any other tool. Plugin 0.2: `practices` and `security-check` skills (adapted from the owner's own skills) and a `workflows` skill that links ship, deep-refactor and humanizer work to the board. Plugin 0.3 (2026-12-25): `practices` checks images, videos and other heavy files, optimizes what it can and suggests what to do about the rest.
9. **v0.10 — AI connection** (built 2026-12-22, owner's request): the top bar says which AI client is connected over MCP, and Activity lists its tool calls live with how each ended (`packages/core/src/mcp-log.ts`).
10. **v0.2.0 release — updates** (built 2027-01-02, owner's request): the desktop app finds, verifies and installs newer releases (Settings → Updates); `.github/workflows/release.yml` builds and signs them for Windows and macOS.

## Deferred (with reason)
- v0.5, fujin (formerly depstorm) on repo-core as an npm package: dropped 2026-12-17. The owner keeps Kodo and fujin standalone, because this code is a small feature in Kodo.
- Pipelines per branch, idea promotion, activity view with undo UI (release 2): MVP first.
- OSV audits for Python, Rust, Go; Markdown export; GitHub Issues sync (release 3): only if wanted.
- Linux installers: Windows and macOS first.
- Dark theme: oriie has none yet.

## Known limitations (documented, accepted)
- Site health needs Chrome and the `lighthouse` package: present with `pnpm start`; the desktop app looks for `lighthouse` on PATH (`npm i -g lighthouse`), since bundling it would add ~20 MB.
- GitHub-only CI. JS-only audits. Phone and tablet widths work (2026-12-16) but the app is designed for the desktop.
