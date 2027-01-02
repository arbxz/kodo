---
name: security-check
description: "arbxz's security check for web apps, with findings on Kodo's board: a process-by-process review of sign-up, login, sessions, password reset, invites, two-step login, roles and permissions, uploads, money flows, user content, emails, admin actions, account deletion, the web layer, hosting, secrets, backups and dependencies, measured against OWASP ASVS 5.0 (level 2) and NIST SP 800-63B-4. It ends in a written audit with severities, then the fixes with tests. Use before a launch, before a big release, after adding auth, payments, uploads or admin features, when the user says 'security check', 'security review', 'cybersec review', 'pentest my app', 'is this secure', 'auth best practices' or 'arbxz security check', or when kodo:practices closes a phase that touched auth, money or user data."
---

# arbxz security check

A review of every process in the app, one by one, measured against the current standards, ending in a written
audit and then fixes with tests. Follow the project's CLAUDE.md where it's more specific, and keep the
`kodo:practices` rules: tests for the fixes, a version bump before main, humanized writing, nothing pushed or
merged without the user's OK for that push.

**Kodo holds the findings.** Follow the `kodo` skill alongside this one. The audit doc stays the full record. Kodo
gets an epic for the review and a ticket per finding, so what's open shows on the board and in the project's brief.

The standards to measure against (look up the current versions if a new one may be out; these are from 2025):

- **OWASP ASVS 5.0**, level 2 for anything with accounts, money or personal data. V6 Authentication, V7 Session
  Management, V8 Authorization, plus V3 for cookies and CSRF.
- **NIST SP 800-63B-4** (July 2025) for passwords, MFA and session lifetimes. Admins are AAL2 (password plus a
  second factor), password-only users are AAL1.
- **OWASP cheat sheets** for the details: authentication, session management, file upload, CSRF, password storage,
  logging.

`${CLAUDE_PLUGIN_ROOT}/skills/security-check/references/` holds three files. Read the first two before starting:
- `checklist.md` has every check, grouped by process, with what to look for and the usual fix.
- `lessons.md` has the mistakes that came up in real reviews.
- `report-template.md` is the shape of the written audit.

## The run

### 1. Map the processes

Read the route map, the auth middleware, the session code, the schema, the deploy config (compose file, reverse
proxy config, env template) and CLAUDE.md. List the processes the app has. Typical ones:

sign-up · email confirmation · login · two-step login · sessions · password reset and change · invites ·
roles and permissions · each resource owned by a tenant (shop, team, project) · uploads · search and listing ·
checkout, orders, payments, payout details · reviews, reports, messages · emails · admin actions and audit log ·
account deletion and privacy · web layer (headers, CSP, redirects, CSRF) · hosting, secrets, backups · dependencies

Skip what the app doesn't have and say so in the report.

### 2. Automated checks first

Run them before reading code, so the review isn't spent on what a tool finds:

- Dependency audit: `pnpm audit --prod` (or `npm audit`, `pip-audit`, `cargo audit`...). Kodo's
  `list_vulnerabilities` has the last audit per repo; `run_audit` refreshes it.
- Secrets and personal information: run the `kodo:sensitive-check` skill, which covers the files, every past commit and
  the ignored files on disk. A working secret that was ever pushed is a High finding, even if it was deleted since.
- Risky code: grep for `dangerouslySetInnerHTML`, `innerHTML`, `eval(`, `new Function`, `sql.raw` / raw query
  strings, `child_process`, open `redirect(` targets, `cors(` with `*`, `secure: false`.
- Route guards: list every route per file next to its guard, and look for any route without one.

### 3. Review each process

Go through the checklist one process at a time. For each, read the actual code path end to end (the
route, the middleware, the helper, the query), and check it against the list. Note what's good as well as what's
wrong, since the report should show what was verified.

Rules while reviewing:

- **Verify, don't assume.** Read the handler before claiming a route is unguarded; trace the query before
  claiming an IDOR. A finding needs the file and the path that shows it.
- **Think about the whole flow**, not one endpoint. The worst bugs here were flows that skipped a step: a
  password reset that logged in past two-step login, an invite that did the same, an admin path that skipped the
  owner-only check (see `lessons.md`).
- **Think about the planned setup**, not only today's. A CDN or proxy in front changes client IPs and breaks rate
  limits; a shared cookie across subdomains changes which cookie prefix is possible.
- **Money and personal data first.** Anything that changes where money goes (payout or payment details) or who
  can see buyers' addresses gets the closest look.

### 4. Write the audit

Write `docs/audits/<YYYY-MM-DD>-security.md` from `report-template.md`:

- a summary table: number, severity, process, one-line finding, Kodo ticket
- one section per process: **Good** (what was verified) and **Issues** (each with the fix)
- a suggested order: before launch, with a planned infrastructure change, soon after, small fixes

Severities:

- **High**: someone can take over accounts, see other people's data, move money, or act as an admin. Fix
  before launch.
- **Medium**: a missing layer (CSP, body limits, bot protection, backups) or a planned change that would open a
  hole. Fix soon, or before that change.
- **Low**: hardening and hygiene.

For an auth-focused run, also write a scorecard (`docs/audits/<date>-auth-best-practices.md`): one table per area,
each row a requirement with its source (ASVS or NIST section), what the app does, and ✅ / ⚠️ / ❌.

**On Kodo:**
- `create_epic` "Security review <date>", with the audit file's path in the summary.
- One ticket per finding in the epic. The title is the finding's short name. The body holds the process, what's
  wrong, the fix and the standard, and never an exploit's working payload or any secret found.
- Priority: high for High, med for Medium, low for Low.
- Set `needs_you` on High findings, since launch waits on them. Things that aren't code (server, DNS, backups)
  become todos for the user with `add_todo`, tied to the project.
- Put each ticket's key in the summary table.

Run the report through `humanizer:humanizer`. Then give the user a short summary in chat: what's solid, the
high and medium findings in plain words, and what isn't code (server, DNS, backups). Ask before fixing.

### 5. Fix, with tests

When the user says to fix:

- Work on a branch. Keep each fix small and explain the standard it follows. Move the finding's ticket to in
  progress when you start it.
- **Every security fix gets a test that would fail without it**: a unit test for pure logic (TOTP vectors,
  redaction, password rules, env defaults), and a browser or API test for flows (a 403 for the wrong role, a
  login that asks for the code, an email that must arrive, a request that must be refused by the API as well as
  hidden in the UI).
- Test the refusal in the API, not only the disabled button.
- Run the project's full suite: typecheck, unit tests, build, browser tests, and any API scripts (smoke,
  regressions). Run browser tests twice when timing could matter.
- If a check is off in tests (an external service, a production-only rule), exercise it once by hand and say so.
- Update CLAUDE.md with the new rules (one line each, where future sessions will see them), the README's deploy and
  security checklist, the env template, and the audit doc's "Fixed" section.
- When a fix lands, `add_ticket_note` with what changed and the test that covers it, clear `needs_you`, and move the
  ticket to the last column.
- Raise the version. Commit with a conventional message. Push or merge only when the user says so for this push.

Things that aren't code (server hardening, DNS records, backup encryption, proxy settings) go into the README as a
checklist and into config files as ready, commented blocks, so the user can switch them on. Their todos stay open
until the user ticks them.

## Re-running

On a later run, read the previous audits in `docs/audits/` and the open tickets in the earlier security epics
first (`get_board` with the epic). Start the report with what's still open from last time, check the earlier fixes
still hold (their tests should still be there and passing), then review only what changed since, plus anything the
earlier report marked as not covered.
