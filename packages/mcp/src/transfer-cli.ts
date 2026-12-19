import fs from "node:fs/promises";
import { logToStderr } from "@kodo/repo-core";
import { Kodo, KodoError, dbFile, type ImportReport } from "@kodo/core";

/** One line per kind of thing, for a person reading a terminal. */
export function describeReport(r: ImportReport): string[] {
  const lines = [
    `${r.dry_run ? "Would add" : "Added"} ${r.projects.added} project(s), ${r.tickets} ticket(s), ${r.epics} epic(s), ${r.links} link(s), ${r.todos} todo(s), ${r.ideas} idea(s), ${r.sites} site(s) with ${r.site_runs} run(s).`,
  ];
  const here = r.projects.already_here + r.already_here;
  if (here) lines.push(`${here} item(s) were already here and were left as they are.`);
  for (const n of r.projects.renamed) lines.push(`"${n.from}" is already a project here, so it comes in as "${n.to}".`);
  for (const n of r.projects.prefixes) lines.push(`${n.from} is already a ticket prefix here, so ${n.project}'s tickets become ${n.to}-1, ${n.to}-2 and so on.`);
  for (const m of r.repos.missing) lines.push(`Repo ${m.name} (${m.path}): ${m.reason}. Its tickets keep no repo.`);
  if (r.repos.missing.length && r.repos.missing_parent) lines.push(`If those repos are in another folder here, run again with --from ${r.repos.missing_parent} --to <that folder>.`);
  return lines;
}

/** `export` writes the file to stdout; `import <file>` adds it to this install. Returns the exit code. */
export async function runTransfer(argv: string[], dbPath = dbFile(), out: (s: string) => void = (s) => process.stdout.write(s), err: (s: string) => void = (s) => process.stderr.write(s)): Promise<number> {
  logToStderr();
  const [cmd, ...rest] = argv;
  const kodo = new Kodo({ dbFile: dbPath });
  try {
    if (cmd === "export") {
      if (rest.length) throw new KodoError("invalid", "export takes no arguments; redirect its output to a file: kodo-mcp export > kodo.json");
      out(JSON.stringify(kodo.exportData(), null, 2) + "\n");
      return 0;
    }
    let file: string | undefined;
    let dryRun = false;
    let from: string | undefined;
    let to: string | undefined;
    for (let i = 0; i < rest.length; i++) {
      const a = rest[i];
      if (a === "--dry-run") dryRun = true;
      else if (a === "--from") from = rest[++i];
      else if (a === "--to") to = rest[++i];
      else if (!a.startsWith("--") && !file) file = a;
      else throw new KodoError("invalid", `Unknown argument: ${a}`);
    }
    if (!file) throw new KodoError("invalid", "Usage: kodo-mcp import <file> [--dry-run] [--from <old folder> --to <new folder>]");
    if ((from === undefined) !== (to === undefined)) throw new KodoError("invalid", "--from and --to go together.");
    let data: unknown;
    try {
      data = JSON.parse(await fs.readFile(file, "utf8"));
    } catch {
      throw new KodoError("invalid", `${file} couldn't be read as JSON.`);
    }
    const report = await kodo.importData(data, { dryRun, remap: from && to ? [{ from, to }] : undefined }, "ui");
    err(describeReport(report).join("\n") + "\n");
    return 0;
  } catch (e) {
    err(`${e instanceof Error ? e.message : String(e)}\n`);
    return 1;
  } finally {
    kodo.close();
  }
}
