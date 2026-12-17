// Moved from depstorm (now fujin) src/git.ts (2026-12-16) for Kodo; behaviour unchanged.

/**
 * Git errors embed the command line, which for token-in-URL remotes means the
 * credential ends up in logs and reports. Strip anything that looks like one.
 */
export function redactGitError(value: unknown): string {
  const raw = value instanceof Error ? value.message : String(value);
  return raw
    .replace(/([a-z][a-z0-9+.-]*:\/\/)[^/@\s]+:[^/@\s]+@/gi, "$1***:***@")
    .replace(/\b(gh[pousr]_|github_pat_)[A-Za-z0-9_]{10,}/g, "$1***")
    .replace(/\b(glpat-)[A-Za-z0-9_-]{10,}/g, "$1***");
}
