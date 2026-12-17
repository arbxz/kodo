// Moved from depstorm (now fujin) src/research.ts (2026-12-16) for Kodo; behaviour unchanged.

/** owner/repo from a GitHub remote or registry repository URL, or null. */
export function parseGitHubRepo(url: string): { owner: string; repo: string } | null {
  const m = /github\.com[/:]([^/\s]+)\/([^/\s#]+?)(?:\.git)?(?:[/#].*)?$/.exec(url.trim());
  return m ? { owner: m[1], repo: m[2] } : null;
}
