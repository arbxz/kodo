import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { Kodo, type KodoOptions } from "@kodo/core";
import { createServer } from "../../src/server.js";

const dirs: string[] = [];

export function tempDir(prefix = "kodo-mcp-test-"): string {
  const d = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), prefix)));
  dirs.push(d);
  return d;
}

export function cleanup(): void {
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
}

/** Identities that must never reach an MCP result. */
export const PERSONAL = ["Ada Example", "ada.secret@example.com", "Bob Committer", "bob.hidden@example.org", "carol@corp.example", "@octo-dana"];

export const GIT_ENV = {
  ...process.env,
  GIT_CONFIG_NOSYSTEM: "1",
  // Not os.devNull: git on Windows takes /dev/null but refuses \\.\nul.
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_AUTHOR_NAME: "Ada Example",
  GIT_AUTHOR_EMAIL: "ada.secret@example.com",
  GIT_COMMITTER_NAME: "Bob Committer",
  GIT_COMMITTER_EMAIL: "bob.hidden@example.org",
};

export function git(cwd: string, ...args: string[]): string {
  return execFileSync("git", args, { cwd, env: GIT_ENV, encoding: "utf8" });
}

export function makeRepo(parent: string, name: string, message = "Initial commit"): string {
  const dir = path.join(parent, name);
  fs.mkdirSync(dir, { recursive: true });
  git(dir, "init", "-q", "-b", "main");
  fs.writeFileSync(path.join(dir, "package.json"), JSON.stringify({ name, version: "1.0.0" }));
  git(dir, "add", ".");
  git(dir, "commit", "-q", "-m", message);
  return dir;
}

/** A Kodo on a temp database, CI and audits faked so tests never reach the network. */
export function kodo(opts: Partial<KodoOptions> = {}): { k: Kodo; root: string } {
  const root = tempDir();
  const k = new Kodo({
    dbFile: ":memory:",
    allowedFolders: [root],
    ...opts,
    collectors: { ci: async () => null, audit: async () => [], ...opts.collectors },
  });
  return { k, root };
}

export interface Reply { ok: boolean; data: any; text: string }

/** A real MCP client talking to Kodo's server over the SDK's in-memory transport. */
export async function connect(k: Kodo): Promise<{ client: Client; call: (name: string, args?: Record<string, unknown>) => Promise<Reply>; outputs: string[] }> {
  const [a, b] = InMemoryTransport.createLinkedPair();
  const server = createServer(k);
  await server.connect(a);
  const client = new Client({ name: "test", version: "0" });
  await client.connect(b);
  const outputs: string[] = [];
  const call = async (name: string, args: Record<string, unknown> = {}): Promise<Reply> => {
    const res = await client.callTool({ name, arguments: args });
    const text = (res.content as { type: string; text: string }[]).map((c) => c.text).join("");
    outputs.push(text);
    return { ok: !res.isError, data: JSON.parse(text), text };
  };
  return { client, call, outputs };
}
