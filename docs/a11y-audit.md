# Accessibility audit: WCAG 2.1 AA

Scope: the Kodo web UI (`apps/web`) as of the `quality` branch, 2026-12-16, at
desktop (1440 px) and phone (390 px) widths. Method: axe-core 4 with the
`wcag2a`, `wcag2aa`, `wcag21a` and `wcag21aa` rules on every page, dialog and
drawer (`pnpm e2e:ui`), keyboard-only walkthroughs, the token contrast table
below, and a review of the code against the criteria axe can't check.

`pnpm e2e:ui` re-runs the automated half; CI runs it only on a release. The manual
half is the checklist at the end: walk it after a change to layout or
interaction.

## Result

All automated checks pass. Eight axe findings and one keyboard bug were found
and fixed in this pass; what remains is listed under "Known gaps".

| Found | WCAG | Fix |
|---|---|---|
| Board cards named by an `aria-label` that didn't match their visible text | 2.5.3 Label in Name | The card's visible text is its name |
| Code and Security tables scroll sideways on a phone but can't be reached by keyboard | 2.1.1 Keyboard | `Scroller`: a named, focusable region |
| The Claude config block in Settings, same | 2.1.1 | Same |
| A moved card lost focus when the board redrew it in its new column | 2.4.3 Focus Order | Focus follows the card after the reload |
| Project cells were `<button>`s holding headings and three stats, read as one long name | 4.1.2 Name, Role, Value; 1.3.1 | An `<article>` with the project name as the button, stretched over the cell |
| Dialog: no focus trap, focus not returned on close | 2.4.3, 2.1.2 | `useModal` |
| Ticket drawer: not exposed as a dialog, no trap, focus lost on close | 4.1.2, 2.4.3 | Labelled `role="dialog"` modal through `useModal` |
| No way past the top bar | 2.4.1 Bypass Blocks | "Skip to content" link, the first Tab stop |
| Changing page left focus on the old button, tab title never changed | 2.4.2 Page Titled, 2.4.3 | `Section · Kodo` titles; focus moves to the new page's heading |
| Moves, scans and checks happened silently | 4.1.3 Status Messages | One polite live region (`announce`) says what changed |
| dnd-kit told screen readers to press Space to pick up a card, which Kodo doesn't support | 3.3.2 Labels or Instructions | Kodo's own instructions; dnd-kit's announcements off |
| A saved form, an export or a copy said so only to screen readers, or for an instant | 4.1.3, 2.2.1 | Buttons show they're working for at least half a second and keep focus; a card says how it went, announced once, held while hovered or focused |
| The Claude toast vanished after 6 s even while being read or clicked | 2.2.1 Timing Adjustable | 8 s, paused while hovered or focused |
| The selected item in a project's menu turned light-on-light on hover | 1.4.3 Contrast | Keeps its ink colour |

## Contrast (oriie tokens)

Text needs 4.5:1, focus indicators and control boundaries 3:1.

| Foreground | on `--bg` | on `--panel-2` | Used for |
|---|---|---|---|
| `--text` #282828 | 12.69 | 13.63 | Body text |
| `--text-dim` #5e5e5b | 5.60 | 6.02 | Labels, hints |
| `--accent-ink` #c42a00 | 4.91 | 5.28 | "Needs you" tag |
| `--warn` #8a5300 | 5.45 | 5.85 | High severity, check results |
| `--danger` #b42318 | 5.66 | 6.08 | Critical, errors, CI failed |
| `--select` #1f55d6 | 5.43 | 5.83 | Selected card outline |
| `--accent` #fa3600 | 3.23 | 3.47 | Focus ring, marks (non-text only) |
| `--line-strong` #84837e | 3.27 | 3.51 | Input and button borders |
| `--line` #b3b3af | 1.81 | 1.95 | Decorative rules only, never a control's edge |

`--accent` fails as text and is never used as text. Disabled controls (40 %
opacity) are exempt under 1.4.3.

## Keyboard

- Tab order follows the page: skip link, sections, page actions, content.
- Every focusable control shows a 2 px solid `--accent` outline
  (`:focus-visible`); `e2e:ui` tabs through the Projects page and the board
  and checks each stop's computed outline.
- Board card: Enter or Space opens it; Alt+Left/Right moves it a column,
  Alt+Up/Down within its column. Todo card: Alt+Left/Right.
- Dialogs and the drawer: focus moves in, Tab cycles inside, Escape closes,
  focus returns to the opener.

## Known gaps

- Moving a card by pointer has no keyboard-equivalent *drop position* other
  than one step at a time; fine for a few cards, slow for a long column.
- Reflow (1.4.10) is met at 390 px wide; at 320 px the board columns take
  78 % of the width each and scroll sideways, which 1.4.10 allows for
  two-dimensional content like a board, but other pages were not tested there.
- No dark theme and no `prefers-contrast: more` variant yet (oriie has none).
- Screen reader passes were reasoned from the accessibility tree, not run
  with VoiceOver or NVDA. Do one before v1.

## Manual checklist (after layout or interaction changes)

1. Unplug the mouse: add a project, open a ticket, move it, archive it.
2. Zoom to 200 % at 1280 px: nothing clipped, nothing overlapping.
3. Windows High Contrast / forced colours: focus ring and selection visible.
4. `prefers-reduced-motion`: spinners slow down, nothing slides.
5. VoiceOver (macOS) or NVDA: page changes are announced by their heading,
   card moves and check results are spoken.
