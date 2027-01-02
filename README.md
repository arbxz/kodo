# Kodo

A local-first project tracker that Claude can drive. Each project is one repo or a group of repos.
Kodo shows its board, tickets and epics, git state, CI, dependency advisories and site health
(Lighthouse scores for performance, accessibility, best practices and SEO), plus your todos and ideas. Kodo reads your repositories and never writes to them.

## Run it

Needs Node 22.18+ (24 recommended), pnpm 10 and git. For CI status, also the GitHub CLI (`gh`), signed in.

```sh
pnpm install
pnpm build
pnpm start        # opens http://127.0.0.1:7420
```

Or as a desktop app (needs Rust and the [Tauri prerequisites](https://tauri.app/start/prerequisites/) to build;
see `apps/desktop/README.md`):

```sh
pnpm desktop          # run it
pnpm desktop:build    # make an installer
```

Then use **Add project**, pick a folder (Browse opens Finder), and Kodo finds the repos in it.

**Site health:** open a project's **Site health** tab and add a URL (a local preview or the live site).
Kodo runs Lighthouse on your computer in a headless Chrome, keeps every run's scores and flags drops.
It needs Google Chrome (or `CHROME_PATH`); `pnpm start` has Lighthouse already, and the desktop app
uses `lighthouse` from your PATH (`npm install -g lighthouse`).

## Connect Claude

The MCP server opens the same database as the app, so anything Claude changes shows on the page right away,
marked as Claude's in **Activity**, where you can undo it. The top bar says whether an AI is connected, and **Activity**
lists what it is calling as it happens.

**Claude Code: install the plugin.** It adds the MCP server, a skill that keeps tickets and todos current
while Claude works, `/kodo:handoff`, and two hooks. At session start, Claude is told which project the folder is.
Before finishing, it is asked once to update Kodo if it changed files without doing so. Start Kodo once, then:

```
/plugin marketplace add arbxz/kodo
/plugin install kodo@kodo
```

The plugin also carries the `practices`, `security-check` and `sensitive-check` skills (engineering standards, a security
review, and a search for secrets and personal information, which put their steps and findings on the board), and a `workflows` skill that records ship, deep-refactor and
humanizer work in Kodo. See [plugin/README.md](plugin/README.md). Remove a hand-added `kodo` server (`claude mcp remove kodo -s user`) so
the tools don't appear twice.

**Handing off:** **Copy brief for AI** on a project page (or MCP `get_brief`) gives the project's state as Markdown,
covering what's in progress with its notes, what's next, recent changes and todos. Paste it into any other AI tool.

**Other clients:** **Settings → Connect Claude** shows the exact command and config for your install, with copy buttons. By hand:

- **Claude Code:** `claude mcp add kodo -- node /full/path/to/kodo/packages/mcp/dist/bin.js`
- **Claude Desktop:** Settings → Developer → Edit config, then add:

  ```json
  { "mcpServers": { "kodo": { "command": "node", "args": ["/full/path/to/kodo/packages/mcp/dist/bin.js"] } } }
  ```

Then ask things like "what's blocked in Demo?", "move DEMO-2 to review", "add a todo to renew the domain",
or "note an idea: graph view of blockers", or "check the site health of Demo".

Data lives in `~/Library/Application Support/Kodo` on macOS, `%APPDATA%\Kodo` on Windows and
`~/.local/share/kodo` on Linux. Set `KODO_DATA_DIR` to put it somewhere else, using the same value for both the app and the MCP server.

When fujin or gnom is on the same computer, Kodo's MCP server tells Claude how to use them together, such as noting
a fujin fix on its ticket. It only checks that one of their files exists. Claude uses each app through its own
connection, and Kodo never calls them.

## Works well with

- [gnom](https://github.com/arbxz/gnom): finds the disk space dev work leaves behind (node_modules, build output, package caches, unused containers) and deletes what you pick.
- [fujin](https://github.com/arbxz/fujin): audits your JavaScript projects for vulnerable dependencies, and fixes them on a local branch after checking the build.

Each app works on its own. None of them needs the others.

## Move to another computer

**Settings → Move your data** saves everything you made (projects, boards, tickets, todos, ideas, sites and their
Lighthouse history) to one JSON file, and imports such a file on the other side. Advisories, checks and the activity log
stay behind; Kodo works them out again. An import adds to what's there and skips anything it already has, so running it
twice is harmless, and it shows what the file holds before changing anything.

Repos are found again through the allowed folders. If they sit somewhere else on the new computer, give the old and new
folder in the import and Kodo maps the paths (macOS ↔ Windows works). From a terminal:

```sh
node packages/mcp/dist/bin.js export > kodo.json
node packages/mcp/dist/bin.js import kodo.json --dry-run --from /Users/me/projects --to 'C:\code'
```
