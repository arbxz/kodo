---
name: practices
description: "arbxz's working standards for every project, kept on Kodo's board: deep refactor after each phase, humanized writing, a version bump on every major push to main/prod, a real-data check so no mock or made-up data reaches prod, Lighthouse accessibility and performance budgets, automated tests for major work, pre-push hooks plus CI, and a compact after each phase. Use when starting or setting up a project, when finishing an implementation phase or a big coding session, before pushing or merging to main/prod (always run the real-data check then), before writing docs, commits, PR bodies or UI copy, or when the user says 'arbxz practices', 'end of phase', 'wrap up the phase' or 'ship it'."
---

# arbxz practices

Standards that apply to every project arbxz works on. Follow the project's own CLAUDE.md where it is
more specific, and say so when it conflicts with a rule here.

This skill is used in three ways:

- **Project setup**: the first time it runs in a repo, make sure the repo has the guardrails (section A).
- **End of a phase**: after a phase or a big coding session is implemented, run the closing checklist (section B).
- **All the time**: the rules in section C.

**Kodo is where the work is tracked.** Follow the `kodo` skill alongside this one: the phase's work sits on a
Kodo ticket, each closing step below leaves a note on it, and anything found but not fixed becomes a ticket.
The templates are in `${CLAUDE_PLUGIN_ROOT}/skills/practices/templates/`.

## A. Project setup (once per repo)

Check for each item and add only what's missing. Adapt the templates to the stack:
package manager, test runner, build command, and whether the project has a web front end.

0. **Kodo**: `project_for_folder` with the repo's folder. If Kodo doesn't track it, offer `add_project`.
   Record the setup as one Kodo ticket ("Set up practices") and move it to done when this section is done.
1. **Version**: the project has a single app version (`package.json` `version`, or the stack's equivalent
   such as `pyproject.toml`, `Cargo.toml`, `pubspec.yaml`, the iOS marketing version). Start at `0.1.0` if there is none.
2. **Pre-push hook**: copy `templates/pre-push` to `.githooks/pre-push`, make it executable, and point git at it
   with a `prepare` script (`"prepare": "git config core.hooksPath .githooks"`) so every clone gets it after install.
   It runs typecheck, lint if present, tests and build, and on a push to `main` it also runs the version check.
   No husky or lefthook unless the project already uses one.
3. **CI**: copy `templates/ci.yml` to `.github/workflows/ci.yml`. It runs the same checks on every push and PR,
   the version check on PRs into `main`, and Lighthouse CI for web projects.
4. **Version check**: copy `templates/check-version.mjs` to `scripts/check-version.mjs`. It fails when the version
   on the branch is not higher than the one on `origin/main`.
5. **Lighthouse** (web projects only): copy `templates/lighthouserc.json` to the repo root, set the URLs to the
   project's key pages, and add `@lhci/cli` as a dev dependency. Also add the site to Kodo with `add_site`
   (a local preview URL or the deployed one), so Kodo's daily check tracks the scores.
6. **Tests**: if the project has no test runner, add the stack's usual one (Vitest for Vite/Astro/React,
   Playwright for browser flows, pytest, XCTest...) with one real test, so later phases have somewhere to add tests.
7. Add a short "Practices" section to the project's CLAUDE.md that points to this skill (`kodo:practices`),
   so future sessions load it.

Run the hook and CI commands once locally before committing them, and report what passed.

## B. End of a phase

Run these in order when a phase or a major coding session is done. Don't skip a step silently. If one
can't run, say which one and why, and put the same line in a Kodo note on the phase's ticket.

1. **Tests for the new work.** Every major implementation (a new feature, route, data model, flow,
   or anything handling money, auth or user input) has automated tests that would fail if it broke.
   Write the missing ones now. A pure visual tweak or a copy change doesn't need one.
2. **Deep refactor.** Invoke the `deep-refactor:deep-refactor` skill, scoped to what the phase touched plus
   anything it made worse. The test suite has to pass before and after, unchanged. Its ticket train goes on
   Kodo's board as the `kodo:workflows` skill describes.
3. **Security check** if the phase touched auth, sessions, roles or permissions, money or payment details,
   uploads, admin tools, or personal data. Run the `kodo:security-check` skill, scoped to what changed plus
   what's still open in `docs/audits/`. Its findings are fixed (with tests) or written down, as Kodo tickets,
   before the phase closes. Skip it for phases that only change copy, styling or content, and say so.
4. **Lighthouse** (web projects). Build, serve the production build, and run Lighthouse CI against the key
   pages. It has to meet the budgets in section C. Fix failures before moving on, and report the scores
   (also in a note on the phase's ticket).
5. **Writing pass.** Run the `humanizer:humanizer` skill over everything the phase wrote for people to read:
   README and docs, CLAUDE.md changes, UI copy, error messages, and the commit and PR text.
6. **Real-data check** if this phase is headed for main or prod (section C, "Real data on prod"). Report
   where each new screen's data comes from. If anything shown to users is mock or made up, stop and ask
   the user before pushing, and flag the phase's ticket `needs_you` until they decide.
7. **Version bump** if this phase is headed for main or prod (section C).
8. **Commit** with a conventional message, and push only when the user asks.
9. **Kodo.** Move the phase's ticket to the last column if everything above passed, else leave it where it is.
   `add_ticket_note` with what shipped, the checks' results and what's next. File anything left over as its own ticket.
10. **Compact.** Claude can't run `/compact` itself. Finish by telling the user the phase is closed and that
   now is the time to run `/compact` (or to start a fresh session for the next phase), with a one-line
   summary worth keeping: what shipped, what's next, and any open decisions. Kodo's brief (`get_brief`) holds
   the rest, so the next session starts from it.

## C. Rules that always apply

### Writing

All prose Claude writes or generates for people, in any language, goes through the `humanizer:humanizer` skill
before it's final. That covers docs, READMEs, CLAUDE.md, commit messages, PR titles and bodies, UI copy,
error messages, release notes and articles. Code identifiers and code comments only need to be plain and short.

### Versioning

Every major push to `main` or a production branch raises the app version, using semver:

- **major**: breaking change for users or data (a migration that can't be undone, removed pages or APIs)
- **minor**: a new feature or phase
- **patch**: fixes, refactors and copy changes

Bump with the stack's tool (`npm version minor --no-git-tag-version`, `pnpm version`, `poetry version`...),
note it in the commit (`chore(release): 0.3.0`), and tag the merge commit `v0.3.0` when the user asks to release.
In a monorepo, bump the app that changed. Shared packages stay private and unversioned unless they're published.

#### Preparing a release

When the user asks to "prep a release", follow these steps in each repo, on one Kodo ticket per repo
("Release X.Y.Z"):

1. **Branch, then merge.** Do the work on a branch cut from a freshly pulled default branch (`main`, or
   `master` in gnom). Commit it there, then fast-forward the default branch onto it. If the checkout has
   uncommitted work on another branch, use `git worktree add -b <branch> ../<repo>-<topic> origin/main` and
   leave that checkout alone.
2. **Pick the bump** from what changed since the last tag (see the semver list above). New artwork or icons
   with no new behaviour count as a patch. A repo still on `0.0.0` gets `0.1.0` as its first release.
3. **Make every version file agree.** A web app has `package.json`. A Tauri app has `package.json`,
   `src-tauri/tauri.conf.json`, the `[package]` version in `src-tauri/Cargo.toml`, and the app's own entry in
   `src-tauri/Cargo.lock`; change the lock entry by hand and leave every other crate alone. In a monorepo,
   bump the app that changed, or every app if they ship together (bazart's `apps/web` and `apps/api`).
4. **Use the repo's release commit style.** Check `git log --grep -i release` first and copy what's there:
   `Release X.Y.Z` (oriie, gnom, arbxz, bazart, zap, shadowscript), `release: vX.Y.Z` (Hirameki) or
   `chore(release): workshops X.Y.Z` (Artis Moris). The release commit only touches version files, so stage
   them by path (`git commit -- <files>`), never with `-a`, which would sweep in local files like
   `.claude/launch.json`.
5. **Tag it.** Put an annotated tag on the release commit, with the commit subject as the message:
   `git tag -a vX.Y.Z -m "Release X.Y.Z"`. In a monorepo the tag names the app (`workshops-vX.Y.Z`). A repo
   with no remote (croak) gets the tag locally, on its latest commit.
6. **Check before saying it's done.** Each tag points at its release commit (`git log -1 <tag>`), every version
   file shows the new number, and the build passed on the tagged commit.
7. **Push only when asked**, using `git push origin <branch> <tag>`. A tag push starts the release workflow
   in repos that have one (Hirameki, gnom: `.github/workflows/release.yml`), so confirm the workflow actually
   published the release. Then move the release ticket to done with a note naming the tag.

### Real data on prod

Nothing made up reaches `main` or prod. Mock data, sample records, placeholder names, invented details,
fake or hard-coded test values (a fake outage, a demo user, lorem ipsum) and fixtures belong in tests,
stories and local seeds only. Check this before **every** push or merge to `main` or a production branch,
not only at the end of a phase:

1. **Search the diff** against `origin/main` for mock markers outside tests, fixtures and stories:
   `git diff origin/main... | grep -inE 'mock|fake|dummy|sample|placeholder|lorem|fixture|seed|TEMP|TODO|hard-?coded'`.
   Read every hit.
2. **Trace what users see.** For every value a new or changed screen shows, name its source: an API,
   dataset, database, the user's own input, or a constant that is real and true (copy, real place names,
   config). A value with no real source is mock data, even if it looks plausible, like invented names
   or counts.
3. **No real source yet?** Don't ship it with invented data. Stop and ask the user: wire the real source,
   hide the feature until it has one, or ship it plainly labelled as an example on screen. Never decide this
   silently.
4. **Remove temporary test data** used to check a state by hand (a fake record added to see an error or
   outage state) before committing, and grep for it again before pushing.
5. **Say what you checked** in the push or PR summary: which data each screen uses and where it comes from.

### Accessibility and load (Lighthouse)

For any page a user can reach, the production build must meet:

| Lighthouse | Budget |
|---|---|
| Accessibility | 100 (never ship below 95) |
| Performance (mobile) | 90 or more |
| Best practices | 95 or more |
| SEO (public pages) | 95 or more |
| Largest Contentful Paint | under 2.5 s |
| Cumulative Layout Shift | under 0.1 |
| Total Blocking Time | under 200 ms |

`templates/lighthouserc.json` encodes these, and Kodo's Site health tab shows the same scores per project.
Lighthouse doesn't catch everything, so also check keyboard navigation, visible focus, and contrast when
adding new colour pairs. `design:accessibility-review` helps here.

### Tests

Major implementations ship with automated tests in the same change. Bug fixes come with a test that
reproduces the bug. Don't edit an existing test just to make a change pass. If a test really has to change,
say which one and why.

### Pre-push and CI

Every project has the pre-push hook and the CI workflow from section A. Never bypass them with
`--no-verify` unless the user asks for it for a specific push.
