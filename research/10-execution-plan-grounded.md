# Grounded execution plan — kodo

Based on arbxz/depstorm at its default branch on 2026-12-16 (v1.4.1, ~11.5k lines in src/).

## Phase 0: `@arbxz/repo-core`
Lives in the kodo repo as `packages/repo-core` (pnpm workspace). depstorm switches to it in a later PR in its
own repo.

Modules moved from depstorm `src/` (with their tests from `test/`):

| depstorm module | Why Kodo needs it | Notes |
| --- | --- | --- |
| `discover.ts` | Find projects and workspace members under a folder | Needs `semaphore.ts`, project types |
| `status.ts` | Branch, ahead/behind, changed, stashes, last tag, latest CI | Already logs only `%h %s %cI`: no authors |
| `audit.ts`, `ignore.ts` | npm/pnpm/yarn audit normalised, ignore rules | Pulls severity helpers from `types.ts` |
| `monitored.ts`, `write-file.ts` | Added folders list, atomic writes | Kodo uses its own config path |
| `workspace.ts` | Shared cache, sync between processes | Kodo wraps it; SQLite holds Kodo's own data |
| `semaphore.ts` | Concurrency limits | — |
| from `research.ts`: `parseGitHubRepo` | Map a remote to owner/repo | Move the function only |
| from `git.ts`: `redactGitError` | Strip credentials from git errors | Move the function only |
| from `types.ts` | `ProjectInfo`, `PackageManager`, `Severity`, `AuditResult`, `IgnoreRule`, `DepstormConfig` subset | Split into `types.ts` in the package |

Stays in depstorm: fix, verify, release, overrides, cooldown, research (except one function), pipeline, CLI,
wizard, report, ui-server, scheduler.

Gate: the moved modules' depstorm tests pass unchanged (only import paths edited) in the package.

## Phase 1 layout
```
kodo/
  packages/repo-core/     # phase 0
  packages/core/          # Kodo domain: SQLite (better-sqlite3), projects, boards, tickets, sanitizer, HTTP API
  packages/mcp/           # stdio MCP server over packages/core (@modelcontextprotocol/sdk 1.32.2, as in depstorm and oriie)
  apps/desktop/           # Tauri 2 + React 19 + Vite + Zustand + Lucide, oriie tokens
```
Checks follow the owner's other repos: typecheck, `node --test` or vitest, oxlint, build, pre-push hook,
CI with gitleaks.
