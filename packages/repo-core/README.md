# @arbxz/repo-core

Project discovery, git status, CI lookup and dependency audits for npm, pnpm and yarn
projects, plus a local Lighthouse runner. It is shared by [fujin](https://github.com/arbxz/fujin)
(dependency maintenance) and Kodo (a local project tracker).

It only reads repositories. The one git call that changes anything is `git fetch`.

```sh
npm install @arbxz/repo-core
```

Node 22.18 or newer. ESM only.

## What's in it

| Module | Exports |
|---|---|
| Discovery | `discoverProjects`, `findGitRoot`, `groupByRepository` |
| Git and CI | `collectGitStatus`, `collectCi` (through the GitHub CLI `gh`; missing or signed out means unknown), `redactGitError`, `parseGitHubRepo` |
| Audits | `auditProject`, plus parsers for npm, pnpm, yarn 1 and yarn berry output, and ignore rules |
| Workspace | `Workspace`: the cached list of projects with their status and audits, safe for two processes sharing one cache |
| Lighthouse | `runLighthouse`, `summarizeLighthouse`, `checkSiteUrl` |
| Helpers | `Semaphore`, `mapWithLimit`, `writeFileAtomic`, `logToStderr` |

Child processes are spawned with argument arrays and never a shell.

## Lighthouse is optional

`runLighthouse` needs the `lighthouse` package (a peer dependency, about 20 MB) or a
`lighthouse` command on PATH, and Chrome (set `CHROME_PATH` to choose one). Without
them it returns a result with `error` set and no scores, never a score of zero.
Error reporting to Google is turned off.

## Logging

Progress lines go through consola. A process whose stdout carries a protocol, such as
an MCP stdio server, should call `logToStderr()` before anything else.

## Releasing

A tag `repo-core-vX.Y.Z` on the Kodo repo publishes this package to npm
(`.github/workflows/publish-repo-core.yml`, with the `NPM_TOKEN` secret). The tag
must match `version` in `package.json`. By hand: `pnpm --filter @arbxz/repo-core publish`.

MIT licence.
