#!/usr/bin/env node
// ACCEPTANCE §0, the core promise, end to end with real processes:
// the desktop sidecar (kodo-core) and the MCP server (kodo-mcp) on one
// temp database, a real MCP client over stdio, and the board read back
// through the sidecar's API and its /events stream.
//
// Given a project Demo with two repos, when Claude calls create_ticket then
// move_ticket over MCP, the board shows the ticket in the new column within
// 2 seconds, and get_project returns both repos with branch, ahead/behind
// and changed counts. Exits non-zero otherwise. Needs `pnpm -r build` first.

import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const require = createRequire(path.join(root, "packages/mcp/package.json"));
const { Client } = await import(require.resolve("@modelcontextprotocol/sdk/client/index.js"));
const { StdioClientTransport } = await import(require.resolve("@modelcontextprotocol/sdk/client/stdio.js"));
const { Kodo } = await import(path.join(root, "packages/core/dist/index.js"));

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "kodo-e2e-")));
const dataDir = path.join(tmp, "data");
const code = path.join(tmp, "code");
const env = { ...process.env, KODO_DATA_DIR: dataDir };
const gitEnv = { ...env, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null", GIT_AUTHOR_NAME: "E2E", GIT_AUTHOR_EMAIL: "e2e@example.invalid", GIT_COMMITTER_NAME: "E2E", GIT_COMMITTER_EMAIL: "e2e@example.invalid" };
const children = [];
let failed = false;

function check(ok, what) {
  console.log(`${ok ? "ok  " : "FAIL"} ${what}`);
  if (!ok) failed = true;
}

function makeRepo(name) {
  const dir = path.join(code, name);
  fs.mkdirSync(dir, { recursive: true });
  execFileSync("git", ["init", "-q", "-b", "main"], { cwd: dir, env: gitEnv });
  fs.writeFileSync(path.join(dir, "package.json"), JSON.stringify({ name, version: "1.0.0" }));
  execFileSync("git", ["add", "."], { cwd: dir, env: gitEnv });
  execFileSync("git", ["commit", "-q", "-m", "Initial commit"], { cwd: dir, env: gitEnv });
  return dir;
}

try {
  const api = makeRepo("api");
  const web = makeRepo("web");
  fs.writeFileSync(path.join(web, "draft.md"), "wip");
  execFileSync("git", ["add", "draft.md"], { cwd: web, env: gitEnv });

  // What Settings does: allow the code folder. Then the desktop's own process.
  new Kodo({ dbFile: path.join(dataDir, "kodo.db"), allowedFolders: [code] }).close();
  const sidecar = spawn(process.execPath, [path.join(root, "packages/core/dist/sidecar.js")], { env, stdio: ["ignore", "pipe", "inherit"] });
  children.push(sidecar);
  const { url, token } = JSON.parse(await new Promise((resolve, reject) => {
    createInterface({ input: sidecar.stdout }).once("line", resolve);
    sidecar.once("exit", (c) => reject(new Error(`sidecar exited ${c}`)));
  }));
  const get = async (p) => {
    const res = await fetch(`${url}${p}`, { headers: { authorization: `Bearer ${token}` } });
    if (!res.ok) throw new Error(`${p}: ${res.status} ${await res.text()}`);
    return res.json();
  };

  // The board's live stream, as the webview's EventSource would open it.
  const events = [];
  const stream = await fetch(`${url}/events?token=${token}`);
  (async () => {
    const dec = new TextDecoder();
    for await (const chunk of stream.body) events.push(...dec.decode(chunk).split("\n").filter((l) => l.startsWith("data:")).map((l) => JSON.parse(l.slice(5))));
  })().catch(() => {});

  // Claude's side: a real MCP client starting kodo-mcp over stdio.
  const transport = new StdioClientTransport({ command: process.execPath, args: [path.join(root, "packages/mcp/dist/bin.js")], env, stderr: "inherit" });
  const client = new Client({ name: "kodo-e2e", version: "0" });
  await client.connect(transport);
  const call = async (name, args) => {
    const r = await client.callTool({ name, arguments: args });
    const data = JSON.parse(r.content[0].text);
    if (r.isError) throw new Error(`${name}: ${JSON.stringify(data)}`);
    return data;
  };

  const tools = (await client.listTools()).tools.map((t) => t.name);
  check(tools.includes("create_ticket") && tools.includes("move_ticket"), `MCP lists ${tools.length} tools`);

  await call("add_project", { name: "Demo", repos: [api, web] });
  const ticket = await call("create_ticket", { project: "Demo", title: "Wire the board to MCP" });
  check(ticket.key === "DEMO-1", `create_ticket made ${ticket.key}`);

  const movedAt = Date.now();
  await call("move_ticket", { ticket: ticket.key, column: "In progress" });
  const project = (await get("/projects")).find((p) => p.name === "Demo");
  let seenIn = null;
  while (Date.now() - movedAt < 2000) {
    const sawMove = events.some((e) => e.entity === "ticket" && e.id === ticket.id && e.source === "claude");
    const board = await get(`/projects/${project.id}/board`);
    const col = board.columns.find((c) => c.tickets.some((t) => t.key === ticket.key));
    if (sawMove && col?.name === "In progress") {
      seenIn = Date.now() - movedAt;
      break;
    }
    await new Promise((r) => setTimeout(r, 50));
  }
  check(seenIn !== null, seenIn !== null ? `board showed ${ticket.key} in In progress after ${seenIn} ms, with a live event` : "board did not show the move within 2 s");

  const p = await call("get_project", { project: "Demo" });
  const repos = Object.fromEntries(p.repos.map((r) => [r.name, r]));
  check(Object.keys(repos).sort().join() === "api,web", "get_project returns both repos");
  for (const r of Object.values(repos)) {
    check(r.branch === "main" && r.ahead === 0 && r.behind === 0 && typeof r.changed === "number", `${r.name}: branch ${r.branch}, ahead ${r.ahead}, behind ${r.behind}, changed ${r.changed}`);
  }
  check(repos.web?.changed === 1, "web reports its one staged change");

  // The app shows who is connected and what they call, and notices when they leave.
  const mcp = await get("/mcp");
  check(mcp.sessions.length === 1 && mcp.sessions[0].client === "kodo-e2e", `the app sees the client: ${mcp.sessions.map((s) => s.client).join(", ") || "nobody"}`);
  check(mcp.calls.some((c) => c.tool === "move_ticket" && c.target === "DEMO-1 → In progress" && c.state === "done"), "the app lists the move_ticket call and that it worked");
  check(events.some((e) => e.entity === "mcp"), "calls arrive as live mcp events");
  await client.close();
  const leftAt = Date.now();
  let left = false;
  while (!left && Date.now() - leftAt < 3000) {
    left = (await get("/mcp")).sessions.length === 0;
    if (!left) await new Promise((r) => setTimeout(r, 50));
  }
  check(left, "the client shows as gone after it disconnects");
} catch (err) {
  check(false, err instanceof Error ? err.message : String(err));
} finally {
  for (const c of children) c.kill();
  fs.rmSync(tmp, { recursive: true, force: true });
}

console.log(failed ? "FAILED" : "OK");
process.exit(failed ? 1 : 0);
