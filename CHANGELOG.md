# Changelog

What changed for people who use Kodo. Each section is that version's release
notes, and Settings → Updates shows it. What AI clients are told is in
`packages/core/src/changelog.ts`.

## [Unreleased]

- Todo and ticket cards show the start of their description.
- Todos open, so you can read and edit the description and every other field.
  The form for a new todo takes a description too.
- Closing a todo or ticket with Escape or a click outside keeps what you typed.

## [0.2.1] - 2027-01-02

- Kodo also looks for updates every 4 hours while it's open, so a window you
  leave open hears about a new version too. A notice you dismiss stays away
  until there's a newer one.
- Forms show when they're working, and a card says how it went.

## [0.2.0] - 2027-01-02

- Kodo can update itself. Settings → Updates shows the version you have, finds
  newer ones and installs them. It looks when Kodo opens; you can turn that off.
- Kodo runs on Windows, with its own installer.
- A site check says when Lighthouse isn't installed, on Windows too.
- On Windows, Claude finds a folder's project however the path is written, and
  an import suggests the right folder for repos it can't find.

After updating, restart your AI client so it starts the new Kodo connection.
