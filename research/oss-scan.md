# OSS reuse scan — kodo

Checked 2026-12-16. Sources: https://github.com/arbxz/depstorm , https://github.com/arbxz/oriie , https://github.com/MrLesk/Backlog.md ("Markdown‑native Task Manager & Kanban visualizer for any Git repository"), https://github.com/BloopAI/vibe-kanban (README heading: "Vibe Kanban is sunsetting.").

**Verdict: BUILD Kodo, REUSE depstorm's core as a shared package and oriie's design system and MCP patterns.**
No existing tool combines multi-repo projects, live git and CI state, dependency advisories and personal
boards (tickets, todos, ideas) behind one MCP server.

| Tool | Covers | Gap for Kodo | Verdict |
| --- | --- | --- | --- |
| arbxz/depstorm (owner's) | Project discovery from folders, Add folder, git branch/ahead/behind/stash/tag, latest CI run via `gh`, npm/pnpm/yarn audits with ignore rules, MCP over stdio, Tauri dashboard | No project grouping, boards, epics, todos or ideas | **Reuse**: extract discovery, status, audit and workspace modules into `@arbxz/repo-core` |
| arbxz/oriie (owner's) | Design system (paper, ink, vermilion; Familjen Grotesk + Geist Mono), Tauri 2 shell, MCP server pattern, security audits | Different domain (house plans) | **Reuse** tokens, component specs, CSP and MCP practices |
| MrLesk/Backlog.md (MIT) | Markdown task files per repo, terminal and web kanban, milestones, dependencies, MCP for agents | One board per repo; no git/CI/vulnerability view; no cross-project todo board | **Borrow** the optional Markdown export idea (phase 3) |
| BloopAI/vibe-kanban | Kanban that runs coding agents in workspaces | README announces it is sunsetting; built to run agents, not to track status | **Don't adopt** |
| GitHub Projects + Issues | Boards, sub-issues as epics, Actions next to code | Online only, per org; no local git state; no private idea pad | **Optional sync** later |

## Reinvention risks acknowledged
- Git status, CI lookup and audits must NOT be rewritten: they come from depstorm's tested code.
- Kanban drag and drop: use an existing accessible library (dnd-kit) rather than a hand-rolled one.
