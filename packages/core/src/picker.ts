import { execFile } from "node:child_process";

/**
 * Open the system's own folder chooser and return the chosen path, or null
 * if the person cancelled. The core runs on the person's machine, so the
 * dialog appears there; nothing from the request reaches the command line.
 */
export type Runner = (cmd: string, args: string[]) => Promise<{ code: number; stdout: string }>;

const run: Runner = (cmd, args) =>
  new Promise((resolve, reject) => {
    execFile(cmd, args, { timeout: 5 * 60_000, windowsHide: false }, (err, stdout) => {
      if (err && typeof (err as NodeJS.ErrnoException).code === "string") return reject(err);
      resolve({ code: err ? Number((err as { code?: number }).code ?? 1) : 0, stdout: String(stdout) });
    });
  });

const PROMPT = "Choose a folder for Kodo";
const FILE_PROMPT = "Choose a Kodo export file";

/** The chooser for a folder, or for one JSON file (an export to import). */
export function pickerCommand(platform: NodeJS.Platform, kind: "folder" | "file" = "folder"): { cmd: string; args: string[] } | null {
  if (kind === "file") {
    if (platform === "darwin") return { cmd: "osascript", args: ["-e", "tell me to activate", "-e", `POSIX path of (choose file with prompt "${FILE_PROMPT}" of type {"json", "public.json"})`] };
    if (platform === "win32") {
      const ps =
        "Add-Type -AssemblyName System.Windows.Forms;" +
        "$d = New-Object System.Windows.Forms.OpenFileDialog;" +
        `$d.Title = '${FILE_PROMPT}';` +
        "$d.Filter = 'Kodo export (*.json)|*.json';" +
        "if ($d.ShowDialog((New-Object System.Windows.Forms.Form -Property @{TopMost=$true})) -eq 'OK') { $d.FileName } else { exit 1 }";
      return { cmd: "powershell.exe", args: ["-NoProfile", "-STA", "-Command", ps] };
    }
    return { cmd: "zenity", args: ["--file-selection", "--file-filter=*.json", `--title=${FILE_PROMPT}`] };
  }
  if (platform === "darwin") {
    return { cmd: "osascript", args: ["-e", "tell me to activate", "-e", `POSIX path of (choose folder with prompt "${PROMPT}")`] };
  }
  if (platform === "win32") {
    const ps =
      "Add-Type -AssemblyName System.Windows.Forms;" +
      "$d = New-Object System.Windows.Forms.FolderBrowserDialog;" +
      `$d.Description = '${PROMPT}';` +
      "if ($d.ShowDialog((New-Object System.Windows.Forms.Form -Property @{TopMost=$true})) -eq 'OK') { $d.SelectedPath } else { exit 1 }";
    return { cmd: "powershell.exe", args: ["-NoProfile", "-STA", "-Command", ps] };
  }
  return { cmd: "zenity", args: ["--file-selection", "--directory", `--title=${PROMPT}`] };
}

let busy = false;

export async function pickFolder(platform: NodeJS.Platform = process.platform, runner: Runner = run): Promise<string | null> {
  return pick("folder", platform, runner);
}

export async function pickFile(platform: NodeJS.Platform = process.platform, runner: Runner = run): Promise<string | null> {
  return pick("file", platform, runner);
}

async function pick(kind: "folder" | "file", platform: NodeJS.Platform, runner: Runner): Promise<string | null> {
  const c = pickerCommand(platform, kind);
  if (!c) return null;
  if (busy) throw Object.assign(new Error("A folder chooser is already open."), { kodo: "conflict" });
  busy = true;
  try {
    const { code, stdout } = await runner(c.cmd, c.args);
    const out = stdout.trim();
    if (code !== 0 || !out) return null;
    return out.length > 1 && /[\\/]$/.test(out) ? out.slice(0, -1) : out;
  } finally {
    busy = false;
  }
}
