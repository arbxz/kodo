# Kodo for Claude Code

This plugin makes Claude keep Kodo current while it works. Claude puts tasks on tickets, moves them as they progress, leaves notes, and updates the todos the work settles. You watch it all on Kodo's board. When you switch to another AI tool, Kodo's brief gives that tool the context.

## What's in it

| Part | What it does |
|---|---|
| `kodo` MCP server | Kodo's tools (tickets, todos, ideas, briefs). It runs this machine's Kodo, so it always matches your installed version. |
| `kodo` skill | How to work with Kodo: find the folder's project, read the brief, one ticket per piece of work, move it, add notes, update todos. |
| `/kodo:handoff` | Updates the tickets, then prints the brief to paste into another tool. |
| `practices` skill | The engineering standards (from arbxz-practices): at a phase's end and before a push to main it runs the checks, version bump, Lighthouse, media check (optimizes heavy images and videos, suggests what to do about the rest), secrets and personal info check, docs and writing pass, and records each step on a Kodo ticket. Its templates (pre-push hook, version check, media check, secrets and personal info check, CI, Lighthouse budgets) are in `skills/practices/templates/`. |
| `security-check` skill | The security review (from arbxz-security-check), against OWASP ASVS 5.0 level 2 and NIST SP 800-63B-4. Writes the audit to `docs/audits/`, opens an epic with a ticket per finding, and moves them as fixes land. |
| `sensitive-check` skill | Looks for secrets and personal information in one project or all of them: the files, every past commit, and ignored files saved on disk. Opens a ticket for each thing to fix, without the value in it. |
| `workflows` skill | Links the other plugins you use to Kodo: ship phases, deep-refactor, test-refactor and doc-refactor PR trains, and humanizer passes become epics, tickets and notes. Those plugins are installed on their own; this one only tells Claude how to record their work. |
| Session start hook | Tells Claude which Kodo project the folder is and what's open. |
| Stop hook | If Claude edited files and didn't update Kodo, it asks Claude once to do so before finishing. This only happens in folders Kodo tracks. |

## Install

Kodo must be installed and started once, either the desktop app or `pnpm start` in its folder. Each start records where Kodo's MCP server is (`mcp.json` in Kodo's data folder), and the plugin reads that.

```
/plugin marketplace add arbxz/kodo
/plugin install kodo@kodo
```

If you added Kodo's MCP server by hand before (`claude mcp add kodo …`), remove it so the tools don't appear twice:

```
claude mcp remove kodo -s user
```

## Finding Kodo

`scripts/kodo.mjs` starts the first one it finds:

1. `KODO_MCP_SCRIPT`, a path to kodo-mcp's script.
2. `mcp.json` in Kodo's data folder.
3. `../packages/mcp/dist/bin.js`, when the plugin is loaded from a Kodo checkout (`claude --plugin-dir ./plugin`).

The hooks keep a small per-session flag (whether files changed since Claude last wrote to Kodo) in the plugin's data folder. They never send anything anywhere.
