import os from "node:os";
import path from "node:path";

/**
 * Where Kodo keeps its database: KODO_DATA_DIR when set, else the platform's
 * usual place for app data. The desktop sidecar and the MCP server both use
 * this, so Claude and the board read and write the same file.
 */
export function dataDir(env: NodeJS.ProcessEnv = process.env, platform: NodeJS.Platform = process.platform): string {
  if (env.KODO_DATA_DIR) return path.resolve(env.KODO_DATA_DIR);
  const home = os.homedir();
  if (platform === "win32") return path.join(env.APPDATA || path.join(home, "AppData", "Roaming"), "Kodo");
  if (platform === "darwin") return path.join(home, "Library", "Application Support", "Kodo");
  return path.join(env.XDG_DATA_HOME || path.join(home, ".local", "share"), "kodo");
}

export function dbFile(env: NodeJS.ProcessEnv = process.env): string {
  return path.join(dataDir(env), "kodo.db");
}
