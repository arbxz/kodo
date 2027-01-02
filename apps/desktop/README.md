# Kodo desktop

Kodo in its own window. The app starts Kodo's core with your Node, waits for
the line it prints once it is listening on 127.0.0.1, and opens the UI the
core serves there. Quitting the app stops the core; so does a crash or a
force-quit, because the app holds the core's stdin open and the OS closes it
however the app ends (`KODO_EXIT_WITH_STDIN`).

The board, Claude's MCP server and `pnpm start` all use the same database
(`~/Library/Application Support/Kodo` on macOS, `KODO_DATA_DIR` to change it),
so Claude's changes appear in the window as they happen.

## Requirements

- **Node 22.18 or newer** on your shell's PATH. The app reads PATH from your
  login shell, so Node from nvm, fnm or Homebrew is found even when the app is
  opened from the Dock. `git` and `gh` are found the same way.
- To build: Rust (stable) and the [Tauri prerequisites](https://tauri.app/start/prerequisites/).

## Run and build

From the repository root:

```bash
pnpm install
pnpm -r build
pnpm desktop          # bundle the runtime, then `tauri dev`
pnpm desktop:build    # bundle, then `tauri build` (installers in src-tauri/target/release/bundle)
```

`pnpm --filter @kodo/desktop runtime` (`scripts/bundle-desktop.mjs`) packs the
core and the MCP server into one file each with esbuild, and copies the built
web UI, into `src-tauri/runtime/`, which ships as an app resource. It is
generated, so it is git-ignored.

## Updates and releases

**Settings → Updates** shows the running version and looks for a newer one:
when Kodo opens and every 4 hours while it is open (unless turned off), or when
asked. An update comes from Kodo's
latest GitHub release and installs only if its signature matches the public
key in `tauri.conf.json`. Version 0.1.0 has no updater, so the first update
from it is a new install by hand.

To release:

1. Raise the version in every file listed in `scripts/release-notes.mjs`, and
   add its section to `CHANGELOG.md`. Merge to `main`.
2. Push the tag: `git tag vX.Y.Z && git push origin vX.Y.Z`.

`.github/workflows/release.yml` checks the versions, builds and signs the
Windows installer and both macOS builds, opens the Windows one on a real
Windows machine, and only then publishes the release. Started by hand instead
(Actions → release → Run workflow), it builds and tests and publishes nothing.

Signing uses the `TAURI_SIGNING_PRIVATE_KEY` repository secret. If that key is
lost, installed copies refuse every later update, so keep a backup.

The installers themselves are not signed with a Windows or Apple certificate
yet, so a first install shows each system's warning.

## Connect Claude

**Settings → Connect Claude** shows the exact command for Claude Code and the
config block for Claude Desktop, pointing at the MCP server inside the app,
with copy buttons.

## Logs

The core's output goes to `core.log` in the app's log folder
(`~/Library/Logs/com.arbxz.kodo/` on macOS). If the core cannot start, the
window says why and shows the end of that log.

## Window

The page's top bar is the window's title bar, the way fujin's window works
(gnom's style). `src-tauri/src/chrome.js` runs before each page and turns the
element marked `data-window-titlebar` into the drag region. On macOS the
window keeps its frame with an overlay title bar and the system draws the
traffic lights over the bar; on Windows and Linux the frame is off and the
script draws Windows 11 style caption buttons.

## Security

The UI is loaded from `http://127.0.0.1:<port>` and gets only the window's
title bar controls (drag, minimize, maximize, close) and the three update commands (`capabilities/core-ui.json`):
no file, shell or other Tauri access. The bundled loading page has the default
core permissions plus the same controls. The window refuses to navigate anywhere but that page and the
local core: CI and advisory links open in your browser, and only `http` and
`https` links are opened. The core's own protections (loopback only, a
per-launch token, a Host check and a strict CSP) are in the main README.
