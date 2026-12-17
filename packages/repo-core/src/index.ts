// Public API of @arbxz/repo-core. Read-only towards repositories except `git fetch`.
export * from "./types.js";
export * from "./discover.js";
export * from "./status.js";
export * from "./audit.js";
export * from "./ignore.js";
export * from "./monitored.js";
export * from "./workspace.js";
export { Semaphore, mapWithLimit } from "./semaphore.js";
export { writeFileAtomic } from "./write-file.js";
export { redactGitError } from "./git-redact.js";
export { parseGitHubRepo } from "./github.js";
export { groupByRepository, type RepoGroup } from "./repos.js";

import consola from "consola";

/**
 * Send repo-core's progress lines (discovery, audits) to stderr. A process
 * whose stdout carries a protocol, like an MCP stdio server, must call this
 * before using anything else here.
 */
export function logToStderr(): void {
  consola.options.stdout = process.stderr;
}
export * from "./lighthouse.js";
