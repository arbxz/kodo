import { simpleGit } from "simple-git";
import { redactGitError } from "@arbxz/repo-core";

/**
 * Hard rule (CONSTITUTION.md): no author, committer or signer identity from a
 * commit reaches the UI, an MCP result, a log or a cache. The first defence
 * is never asking git for it: COMMIT_FORMAT names only the short sha, subject,
 * body and committer date. The second is scrubbing the message text, where
 * people put emails, @handles and trailers.
 */
export const COMMIT_FORMAT = "%h%x00%s%x00%b%x00%cI%x1e";

/** git placeholders that carry identity; tests assert none is ever requested. */
export const IDENTITY_PLACEHOLDERS = ["%an", "%aN", "%ae", "%aE", "%al", "%cn", "%cN", "%ce", "%cE", "%cl", "%GS", "%GK", "%GF", "%GP", "%GG"];

const TRAILER = /^\s*(signed-off-by|co-authored-by|reviewed-by|acked-by|tested-by|reported-by|suggested-by|helped-by|cc|reviewed-on|approved-by)\s*:.*$/gim;
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const ANGLE_EMAIL = /<[^<>\s]+@[^<>\s]+>/g;
const HANDLE = /(^|[\s(\[,;:])@[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})(?![A-Za-z0-9@./-])/g;

export function sanitizeText(text: string): string {
  return text
    .replace(TRAILER, "")
    .replace(ANGLE_EMAIL, "[email]")
    .replace(EMAIL, "[email]")
    .replace(HANDLE, "$1@[user]")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export interface SafeCommit {
  sha: string;
  subject: string;
  body: string;
  date: string;
}

export function parseCommits(raw: string): SafeCommit[] {
  return raw
    .split("\x1e")
    .map((rec) => rec.replace(/^\n/, ""))
    .filter((rec) => rec.trim())
    .map((rec) => {
      const [sha = "", subject = "", body = "", date = ""] = rec.split("\0");
      return { sha, subject: sanitizeText(subject), body: sanitizeText(body), date: date.trim() };
    });
}

/** The git arguments used to read commits; exported so tests can inspect them. */
export function commitLogArgs(limit: number): string[] {
  return ["log", `-n${Math.max(1, Math.min(limit, 100))}`, `--format=${COMMIT_FORMAT}`, "--no-show-signature"];
}

export async function readCommits(gitRoot: string, limit = 10): Promise<SafeCommit[]> {
  try {
    const raw = await simpleGit(gitRoot).raw(commitLogArgs(limit));
    return parseCommits(raw);
  } catch (err) {
    const msg = redactGitError(err);
    if (/does not have any commits|bad default revision/i.test(msg)) return [];
    throw new Error(sanitizeText(msg));
  }
}
