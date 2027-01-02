# kodo — Acceptance criteria (machine-checkable)

Each criterion names the test that proves it. "core" = `packages/core`, "mcp" = `packages/mcp`.

## 0. Core promise (the #1 criterion — required, never optional)
- **Primary path:** Given a folder holding two git repos, when the user adds it as project "Demo" and Claude
  calls `create_ticket` then `move_ticket` over MCP, then the desktop board for Demo shows the ticket in the new
  column within 2 seconds, and `get_project` returns both repos with branch, ahead/behind and changed counts.
  *(e2e: `scripts/e2e-core-promise.mjs` with a temp folder and a real MCP client over stdio)*

## 1. Projects and repos
- When a folder is added, the core shall list every git repo and workspace member under it (depth 3) as candidates, all selected. *(core test, temp repos)*
- The core shall refuse a path outside the allowed folders, after resolving symlinks, with error `path_not_allowed`. *(core test)*
- A repo may belong to several projects (a shared backend); its git state and advisories are stored once. Adding it to a project it is already in shall fail with `repo_in_project`. Removing it from one project shall unscope only that project's tickets, and delete the repo only when no project uses it. A shared repo's CI failures and advisories shall flag every project it is in; tickets stay per project. *(core + mcp test)*

## 2. Boards, epics, dependencies
- New projects shall get columns Backlog, Ready, In progress, Review, Done. *(core test)*
- Ticket keys shall be `<PREFIX>-<n>`, unique per project, never reused after archive. *(core test)*
- If `move_ticket` targets the last column while a `blocks` link to the ticket is from a ticket not in that column, then the core shall refuse with `blocked` and name the blocker keys. *(core + mcp test)*
- If a link would create a cycle, then the core shall refuse with `cycle`. *(core test)*
- Moving a card shall update only the moved row (fractional position). *(core test counts writes)*

## 3. Todos and ideas
- The `todos` board shall exist without any project. *(core test)*
- A todo has a priority (low, med by default, high) and may be tied to a project; both are picked in the form when it is added. *(core and mcp tests, `pnpm e2e:ui`)*
- A todo and a ticket show the start of their description on the card; a todo opens in a drawer to read and edit all of it, and text typed there is saved however the drawer is closed. *(web test, `pnpm e2e:ui`)*
- `capture_idea` shall store text up to 10,000 characters with optional tags and project. *(mcp test)*

## 4. Code, CI, security
- `get_repo_status` shall return branch, detached, upstream, ahead, behind, changed, untracked, stashes, last tag, and up to 10 recent commits. *(core test, temp repo)*
- When `gh` is missing or signed out, CI shall be `unknown`, never `none`. *(repo-core test, as depstorm)*
- `run_audit` shall store advisories with severity and mark those not seen in the previous audit as new. *(core test with a fake audit collector)*

## 4b. Site health
- A project may check up to 20 sites, each an http or https URL with no user name or password, on mobile or desktop settings; any other URL shall fail with `invalid`, and the same URL and device twice with `conflict`. *(core + mcp test)*
- `run_site_check` shall run Lighthouse on this machine (headless Chrome, error reporting off) and store the four category scores, the main metrics and the failing audits for every run. *(repo-core test with a fake CLI; `pnpm e2e:ui` runs the real one against Kodo's own page)*
- A run that cannot load the page shall be stored with its error and no scores, and shall never read as a score of zero. *(core test, `pnpm e2e:ui`)*
- A category that falls 5 points or more since the last scored run is a drop, shown in words on the site and counted on the project card. *(core + web test)*
- Lighthouse runs one at a time; the same site cannot run twice at once (`conflict`). Sites run again on the daily check. *(core test)*

## 5. Privacy (hard rule)
- The commit reader shall never request `%an %ae %cn %ce %GS %GK`. *(core test inspects the git args)*
- Given commit messages containing emails, `@handles` and trailers (`Signed-off-by`, `Co-Authored-By`, `Reviewed-by`), no API response, MCP result, log line or cache file shall contain any of those names or emails. *(core test greps every output channel for the fixtures)*
- CI run objects shall carry no actor or triggering-user field. *(type test + runtime key check)*

## 5b. Package scope and "needs you"
- A ticket may name one package inside its repo; naming one without a repo, or a name npm wouldn't accept, shall fail with `invalid`; clearing the repo clears the package. *(core + mcp test)*
- A project shall show "needs you" when any of its repos has a critical or high advisory, or an open ticket (not in the last column) is flagged `needs_you`; low and moderate advisories shall not. *(core + mcp test)*

## 6. MCP
- The server shall advertise exactly the tools in `packages/mcp/src/catalog.ts`; each has a handler. *(mcp test)*
- Unknown arguments shall be refused with `unknown_field`. *(mcp test)*
- Every MCP write shall add an `activity` row with `source: claude`; `undo` restores the before state. *(mcp test)*
- `archive_*` tools shall require `confirm: true`. *(mcp test)*
- No MCP tool shall run git commands other than read commands and `fetch`. *(mcp test with a spy on the git runner)*

- `whats_new` shall return Kodo's changelog entries the client hasn't seen, the user's own edits in the app since its last call (Claude's own left out), new critical or high advisories, and suggested next steps naming a tool; it then counts as seen unless `peek`. The server's greeting says when something is new. *(core + mcp tests)*

- While a client is connected the app shall name it in the top bar, and list its calls (tool, what it was about, how it ended) as they happen; within seconds of it leaving, or 90 seconds after it is killed, it shall show as gone. Note text, bodies, URLs and results shall not be kept in that list, and a read shall not be announced as a change. *(core + mcp tests, `pnpm e2e`, `pnpm e2e:ui`)*

## 7. Desktop UI
- Every page, dialog and drawer shall pass axe's WCAG 2.0/2.1 A and AA rules at desktop (1440) and phone (390) widths. *(`pnpm e2e:ui`)*
- Every interactive element shall be reachable by keyboard with a visible 2px vermilion focus ring. *(`pnpm e2e:ui` focus check)*
- A card can be moved with the keyboard only: focused, Alt+Left/Right moves it a column, Alt+Up/Down moves it within its column; focus stays on it and the move is announced in a polite live region. (Space and Enter open it, so they are not the move keys.) *(`pnpm e2e:ui`)*
- Dialogs and the ticket drawer are labelled modals: focus moves in, Tab stays inside, Escape closes, focus returns to what opened them. *(component test + `pnpm e2e:ui`)*
- Every form, export, import, copy, archive and check shall show its button working for at least half a second, keep focus on it, ignore a second press meanwhile, then say in a card how it went, with the reason when it failed. The card is announced once, and goes after 8 seconds unless hovered or focused. *(component test, `pnpm e2e:ui`)*
- A skip link is the first Tab stop; opening a page names it in the tab title and moves focus to its heading. *(`pnpm e2e:ui`)*
- Text contrast ≥ 4.5:1, control outlines ≥ 3:1 (oriie token ratios). *(axe)*
- Severity, CI status and Lighthouse scores shall always show a word or number, never colour alone. *(component test)*
- A project can be pinned (a pin toggle button with `aria-pressed`, announced; the pin is filled when pinned). Pinned projects are listed first and show their three most pressing open tickets: high before med before low, then flagged ones, then oldest. Pinned projects sit in their own row under a Pinned heading, the rest under "Other projects" (kept as a drop target when every project is pinned). Projects can be reordered by dragging or with Alt+arrow keys on a card's name (announced, focus kept); the order is saved, and dragging a card into the other row pins or unpins it. Each card says when the project was last opened. *(core, api and component tests, `pnpm e2e:ui`)*
- Dragging a card or todo past the last column shall not scroll or widen the board: the dragged copy is drawn in a fixed layer. *(`pnpm e2e:ui`)*
- Checks (fetch, CI, audit, Lighthouse) run on their own once a day at 09:00 local, catching up once after the machine slept, and each card shows its last check and when it ran, after a restart too. *(core tests, `pnpm e2e:ui`)*

## 8. Security
- The core API shall bind 127.0.0.1 only and refuse requests without the launch token or with another Host. *(core test)*
- Child processes shall be spawned with argument arrays and no shell. *(`scripts/check-no-shell.mjs`, part of `pnpm lint`)*
- No commit pushed to the repo shall carry a personal identity: author and committer are on `.githooks/allowed-identities`, and messages and added lines hold no email address or the pusher's git name, email, login or home path. *(`scripts/check-commits.mjs`: pre-push hook and CI; `pnpm test:scripts`)*

## Rules
- A criterion without a test is not done. QA grades against this file.
