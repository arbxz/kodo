# kodo — Claude Code guide

Kodo is a local-first desktop app that shows each project's tickets, todos, ideas, git state, CI and
dependency advisories, with an MCP server so Claude can manage them. A project is one repo or a group of repos.

## Hard rules (must not bypass)
The non-negotiables are in `CONSTITUTION.md`; read it first. Operationally:
- Kodo never writes to a repository. Git calls are read-only plus `fetch`; no commit, push, merge, checkout, stash or reset.
- Commit data passes through `packages/core/src/sanitize.ts` before it leaves the core. Never ask git for author, committer or signer fields.
- Git, CI, audit and Lighthouse logic lives in `packages/repo-core` (`@kodo/repo-core`, private). It started as a copy of depstorm's code (now arbxz/fujin), but Kodo and fujin are standalone: nothing is published or synced between them (owner, 2026-12-17). Fix bugs in repo-core only.
- MCP tool list is `packages/mcp/src/catalog.ts`; every entry has a handler and a test.
- A change an AI client should know about gets an entry in `packages/core/src/changelog.ts` (ids only grow); `whats_new` serves it.
- UI uses oriie's tokens and rules (`DESIGN.md`, `docs/oriie-MASTER.md`).

## Stack
| Layer | Choice |
|---|---|
| App / server | Node core with loopback HTTP + SSE; MCP stdio server |
| Language / runtime | TypeScript, Node 24 (`>=22.18`), pnpm workspace |
| Storage | SQLite via built-in `node:sqlite`, WAL mode |
| Frontend | Tauri 2, React 19, Vite, Zustand, Lucide, dnd-kit |
| Proxy / host (prod) | none: desktop installer |
| Auth / billing | none: per-launch loopback token |

## Code map
- `packages/repo-core/` — Kodo's read-only repository layer: discovery, git status, CI via `gh`, audits, workspace cache; `lighthouse.ts` runs Lighthouse and keeps a summary
- `packages/core/` — db, services, sanitizer, scheduler, HTTP API
- `packages/mcp/` — MCP server, tool catalog, argument validation
- `plugin/` — the Claude Code plugin (marketplace in `.claude-plugin/`): skills, hooks, and `scripts/kodo.mjs`, which runs the installed `kodo-mcp` (found via `mcp.json` the sidecar writes in the data folder). Hook logic is `packages/mcp/src/hook.ts` (`kodo-mcp hook <event>`)
- `apps/web/` — React UI, served by the core (`pnpm start`)
- `apps/desktop/` — Tauri shell (v0.4): starts the bundled core with the user's Node, opens its URL, stops it on quit (`KODO_EXIT_WITH_STDIN`). `scripts/bundle-desktop.mjs` makes `src-tauri/runtime/`. `cargo test` in `src-tauri`. Updates: `update_status`, `check_update` and `install_update` in `lib.rs`, the page's side in `apps/web/src/updates.ts`
- `research/`, `docs/` — dossier and design master

## Verification (run after changes)
```sh
pnpm install          # also points git at .githooks (pre-push)
pnpm lint             # oxlint (React, jsx-a11y) + scripts/check-no-shell.mjs
pnpm -r build         # before typecheck: packages import each other's dist
pnpm -r typecheck
pnpm -r test          # node:test in packages, Vitest + Testing Library in apps/web
pnpm test:scripts     # scripts/*.test.mjs (the commit checker)
pnpm e2e              # scripts/e2e-core-promise.mjs: real MCP client, temp repos (ACCEPTANCE §0)
pnpm e2e:ui           # Chrome via playwright-core + axe, desktop and phone (ACCEPTANCE §7); CHROME_PATH to pick the browser
```
The pre-push hook (`.githooks/pre-push`) runs `scripts/check-commits.mjs` on the commits being pushed, then lint, build, typecheck and tests. Don't bypass it with `--no-verify` unless asked to for a specific push.

## Accessibility
WCAG 2.1 AA is the bar; `docs/a11y-audit.md` is the audit and `pnpm e2e:ui` holds it. When adding UI:
- Modals use `Dialog` or `useModal` from `components/ui.tsx` (focus in, Tab trapped, Escape, focus back).
- Say what changed with `useStore().announce(...)` (one polite live region in `App.tsx`), not a `role="status"` per item.
- Anything that saves, runs or removes goes through `useAction` (`action.ts`) with an `ActionButton`: the button shows the spinner for at least half a second, then a card in the corner (`components/Notices.tsx`) says how it went. The card announces itself, so don't `announce` as well. Skip the card only where the result is under the pointer or focus (a moved card, a pin) or fields save one after another (the ticket drawer's "Saved").
- Anything that scrolls sideways goes in `Scroller` so the keyboard can reach it.
- A clickable card is a real `button` or a stretched link (`.cell-link`), never a `div` with `onClick`.
- Status needs a word, not only a colour (`Severity`, `Ci`).

## Gotchas
- repo-core tests create real temp git repos; they need `git` on PATH and isolate global git config (see `packages/repo-core/test/helpers`).
- `gh` missing or signed out means CI is unknown, not "no runs".
- A Lighthouse run that fails is stored with `error` and null scores, never as zeros. The CLI comes from repo-core's dependency, else `lighthouse` on PATH (the desktop bundle doesn't ship it). `pnpm e2e:ui` runs it for real, so it needs Chrome.
- Two processes share one database (`dbFile()` in `packages/core/src/paths.ts`, `KODO_DATA_DIR` overrides): the desktop sidecar (`packages/core/src/sidecar.ts`, prints `{url, token}` on its first stdout line) and `kodo-mcp` (`packages/mcp/src/bin.ts`). The board learns of Claude's writes through `Kodo.watchExternal`, which polls `PRAGMA data_version` and turns new `activity` rows into change events. Don't replace it with an in-process emitter: the MCP server is never in the sidecar's process.
- `mcp-log.ts` (sessions, heartbeats, tool calls) is written by `kodo-mcp` and also moves `data_version`; `watchExternal` tells it apart so it never raises a "Claude changed" toast. A tool that stores results without an `activity` row must be in `QUIET_WRITES` (`catalog.ts`), or the board won't refresh when it ends.
- `kodo-mcp`'s stdout is the MCP protocol. Anything that logs must go to stderr; `logToStderr()` from repo-core does that for consola, and must run first.
- `packages/mcp/src/catalog.ts` is the one tool list; `tools.test.ts` fails if a tool has no handler. Arguments go through `args.ts`, which refuses unknown fields.
- A repo can be in several projects (`project_repo`). Git state and advisories hang off the repo, so they're read and audited once.
- `node:sqlite` prints an ExperimentalWarning on Node 22; tests pass `--no-warnings=ExperimentalWarning`. The core runs as a Node sidecar, never inside the webview.

## Pipeline state
Ship pipeline, `.ship/state.yml`. Plan doc: https://claude.ai/artifact/Sshoq1EG5SA2yWciUqPyKC
