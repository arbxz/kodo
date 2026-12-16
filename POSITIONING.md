# kodo — Positioning (phase 0)

One page. Fill it before any research/build. This is the phase-0 artifact and gate.

- **Problem** — the one problem this solves, in one sentence:
  > The state of each of the owner's projects (tickets, todos, ideas, branches, CI, vulnerable dependencies) is spread across repos, terminals and GitHub tabs, and Claude can't read or update any of it in one place.
- **ICP (who it's for)** — specific buyer/user, not "everyone":
  > One developer (the owner) running several personal and client projects, each one repo or a group of repos, who works with Claude Desktop and Claude Code every day.
- **Category** — what shelf it sits on (how people already search for it):
  > Local-first developer project management: a kanban and repo-status dashboard with an MCP server for AI assistants.
- **Differentiators** — why this vs the obvious alternatives (2–4 bullets):
  - A project is a group of repos, added by folder or picked one by one; Backlog.md and GitHub Projects are one board per repo or org.
  - Boards sit next to live git state, CI runs and dependency advisories, reusing depstorm's tested core.
  - Claude manages tickets, todos and ideas through MCP from any chat, and every change it makes can be undone in the app.
  - Commits are shown with no author names, emails or trailers, enforced in the core.
- **Anti-goals** — what this deliberately will NOT do (scope fence):
  - No commits, pushes, merges or releases: Kodo reads repos and only writes its own data.
  - No accounts, no server, no hosted version, no team features.
  - No cloud AI inside the app; the assistant is the MCP client.
- **Honest limits** — where it's weak / what it doesn't claim:
  > GitHub only for CI at first; vulnerability scanning covers npm, pnpm and yarn until phase 3; Windows installer first; not responsive below desktop widths.
- **Success metric** — the single number that says "this worked":
  > The owner runs a full week of work (tickets, todos, ideas, status checks) through Kodo and Claude without opening another tracker.

## ⛔ Owner sign-off (gate 0)
- [x] Owner confirms problem, ICP, and category.
- [x] Owner confirms differentiators and anti-goals.

Record the sign-off (with date) in `.ship/state.yml` before moving to phase 1.
