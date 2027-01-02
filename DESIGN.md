# kodo — Design direction (UI projects)

## ★ Design principle — distinctive, not templated (the north star)
Kodo looks like a drawing set for your projects: paper, ink, hairlines, numbered sheets, one vermilion marker.
It is scanned for status, so density is high and nothing moves that the user didn't move.

## Competitor references
- Linear and GitHub Projects: dense boards, keyboard first. Kodo keeps the density and drops the rounded,
  shadowed SaaS look.
- Backlog.md's browser board: plain and fast, one repo at a time.

## Direction (pick ONE — present 2–3 genuinely DIFFERENT directions, owner chooses)
- **A — Drafting sheet (oriie):** paper, ink, hairlines, mono labels, one vermilion accent — signature: title-block topbar, numbered sidebar sections, hard offset shadow on the dragged card. **Chosen by the owner** ("use design system from oriie", 2026-12-16).
- **B — Terminal dark:** near-black, green and amber status, monospace everywhere — signature: looks like a TUI. Not chosen.
- **C — Soft SaaS:** white cards, 12px radii, blur shadows, pastel labels — signature: Trello-like. Rejected: oriie's MASTER.md lists these as anti-patterns.

## Design tokens (the chosen direction)
From `docs/oriie-MASTER.md` (copy of arbxz/oriie `design-system/oriie/MASTER.md`, 2026-12-16):
- **Type scale:** Familjen Grotesk Variable (brand 19/700 uppercase; stat 22/700; body 13–14/400; buttons 12/600 uppercase) and Geist Mono Variable (labels 11/400 uppercase 0.04em; numbers 13 tabular).
- **Palette:** `--bg #EFEEE9`, `--panel-2 #F7F6F2`, `--text #282828`, `--text-dim #5E5E5B`, `--line #B3B3AF` (decorative only), `--line-strong #84837E` (controls), `--accent #FA3600` (marks, focus; never text), `--accent-ink #C42A00` (text-safe), `--select #1F55D6` (selected card), `--warn #8A5300`, `--danger #B42318`. Light only for now.
- **Spacing / radius / density:** 4 / 8 / 12 / 16 px; radius 0; density 7/10; topbar 48 px, sidebar 300 px, detail drawer 360 px.
- **Motion / states:** 150 ms ease-out colour transitions only; hover inverts (ink fill); focus = 2 px vermilion outline; loading = the one spinner; empty states have one sentence and one action; `prefers-reduced-motion` honoured.

### Kodo additions (keep oriie's rules)
| Need | Token use |
|---|---|
| Severity | `CRIT` and `HIGH` mono tags in `--danger` / `--warn` text with a 1px outline of the same; `MOD`, `LOW` in ink. Word always shown. |
| CI status | Lucide `check` "Passed" ink; `x` "Failed" `--danger`; spinner "Running"; `circle-dashed` "Unknown" `--text-dim`. |
| Blocked ticket | Lucide `lock` + "Blocked by KODO-7"; card's left edge a 3px hatched ink rule. |
| Card | paper, 1px `--line-strong`, key in mono 11, title 13; selected = cobalt outline; dragged = hard offset shadow `6px 6px 0 rgba(40,40,40,.1)`. |
| Button at work | its icon becomes the spinner (Lucide `loader`) and its words say what is happening ("Exporting…"), for at least 500 ms so a fast action can be seen. |
| Result card | bottom right, `--panel-2` with a 1px ink border and the hard offset shadow; Lucide `check`, or `triangle-alert` in `--danger` for a failure. Title, one line of detail, at most one link. 8 s, held while hovered or focused; at most three. |
| Project mark | a 6×6 vermilion square before the project name, as oriie's pane tags. |

## Wireframes (rough is fine — layout intent)
Mockups of the Board and Projects screens (sample data): https://claude.ai/artifact/86gck1cCXgcfD3ZMgUFBgV

- **Home (Projects):** title-block topbar [KODO | Projects | Todos | Ideas | Assistant]. Hairline grid of project cells: name, repos count, open/blocked, branch state, CI, advisories by severity. Primary action ADD PROJECT. Empty: "No projects yet. Add a folder and Kodo will find the repos in it."
- **Catalog / list (Board):** sidebar 01 Board · 02 Code · 03 Security · 04 Epics · 05 Settings. Main: columns as ruled cells, epics as collapsible swimlanes, filter row (epic, priority, repo). Ticket opens in a right drawer.
- **Detail (Ticket drawer):** key + title, column select, epic, priority, repo/branch, Blocks / Blocked by lists with add, body (Markdown), activity with source (You / Claude) and Undo.
- **Code tab:** ruled table, one row per repo: branch, changed, ahead/behind, stashes, last tag, CI, then sanitized recent commits (sha, subject, relative date).
- **Security tab:** advisories grouped by repo, severity tag, package, fix available / needs major, NEW marker, RUN AUDIT.
- **Ideas:** one large capture field ("Write it down before it's gone"), list below with tags; Enter saves.

## Non-negotiables for Build
- Only Lucide icons; icon-only buttons have `aria-label`.
- Tokens only, no raw hex outside the token file.
- Keyboard path for every drag; status never by colour alone.
- Square corners, no blur shadows, no gradients, no second accent.
