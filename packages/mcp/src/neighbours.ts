import fs from "node:fs";
import os from "node:os";
import path from "node:path";

/**
 * The user's other apps, fujin and gnom. Kodo never calls them and works the
 * same without them. All it does is look for the files they leave when they
 * run, and tell the AI client, which may be connected to them as well, how
 * they fit together. Each app does this for itself: nothing is shared.
 */

export type Neighbour = "fujin" | "gnom";

/** The apps that have run on this computer. Only checks that a file exists; reads nothing. */
export function findNeighbours(env: NodeJS.ProcessEnv = process.env, platform: NodeJS.Platform = process.platform, home: string = os.homedir()): Neighbour[] {
  const win = platform === "win32";
  const support = win
    ? env.APPDATA || path.join(home, "AppData", "Roaming")
    : platform === "darwin"
      ? path.join(home, "Library", "Application Support")
      : env.XDG_DATA_HOME || path.join(home, ".local", "share");
  const config = env.XDG_CONFIG_HOME || (win && env.APPDATA ? env.APPDATA : path.join(home, ".config"));
  const cache = env.XDG_CACHE_HOME || (win && env.LOCALAPPDATA ? env.LOCALAPPDATA : path.join(home, ".cache"));
  const any = (...files: string[]) => files.some((f) => fs.existsSync(f));
  const found: Neighbour[] = [];
  if (any(path.join(cache, "fujin", "ui.json"), path.join(config, "fujin", "monitored.json"), path.join(config, "fujin", "prefs.json"))) found.push("fujin");
  if (any(path.join(support, "com.arbxz.gnom", "scan-settings.json"), path.join(support, "com.arbxz.gnom", "last-scan.json"))) found.push("gnom");
  return found;
}

const HINTS: Record<Neighbour, string> = {
  fujin: `- fujin, which fixes the dependency advisories Kodo only lists (connect it from fujin's Help). When a ticket or the user asks for a fix, use preview_fix, then apply_fix once the user agrees, and add_ticket_note with the fix branch or why it was held. Put an advisory that needs a new major on a ticket, with the advisory's URL as source_ref.`,
  gnom: `- gnom, which measures the disk space dev work leaves behind (connect it from gnom's Settings). When the user asks about disk space, or a project is finished or archived, use list_junk with the repo's folder. It can't delete: the user does that in gnom's window.`,
};

/** What to add to the server's instructions; empty when neither app is here. */
export function neighbourHints(apps: Neighbour[]): string {
  if (!apps.length) return "";
  return [
    "The user also has these on this computer, each with its own MCP connection:",
    "",
    ...apps.map((a) => HINTS[a]),
    "",
    "If you don't have an app's tools, carry on without it. Where it would have helped, say once that it can be connected, and don't look for its files or data yourself.",
  ].join("\n");
}
