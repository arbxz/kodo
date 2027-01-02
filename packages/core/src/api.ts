import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { randomBytes, timingSafeEqual } from "node:crypto";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { KodoError } from "./errors.js";
import { pickFile, pickFolder } from "./picker.js";
import { MAX_IMPORT_BYTES } from "./transfer.js";
import type { ChangeEvent, Kodo, Source } from "./kodo.js";

/**
 * The desktop app's API. Loopback only, a fresh bearer token per launch, and
 * the Host header must name this server, which stops other local pages and
 * DNS-rebinding from reaching it. Bodies are JSON, capped at 1 MB (an import, 64 MB).
 */
export interface ApiServer {
  url: string;
  port: number;
  token: string;
  close: () => Promise<void>;
}

type Handler = (ctx: { params: Record<string, string>; query: URLSearchParams; body: Record<string, unknown> }) => unknown | Promise<unknown>;
interface Route { method: string; pattern: RegExp; keys: string[]; handler: Handler; maxBody: number }

const MAX_BODY = 1024 * 1024;
const SOURCE: Source = "ui";

function route(method: string, path: string, handler: Handler, maxBody = MAX_BODY): Route {
  const keys: string[] = [];
  const pattern = new RegExp("^" + path.replace(/:([a-z]+)/g, (_, k: string) => (keys.push(k), "([^/]+)")) + "$");
  return { method, pattern, keys, handler, maxBody };
}

function s(v: unknown): string {
  return typeof v === "string" ? v : "";
}

/** How an MCP client starts this install's server: shown in Settings, so the path is exact. */
export interface McpLaunch {
  command: string;
  args: string[];
}

/** Turn a chooser's failure into the message the UI shows. */
async function chooser(open: () => Promise<string | null>): Promise<{ path: string | null }> {
  try {
    return { path: await open() };
  } catch (err) {
    const e = err as NodeJS.ErrnoException & { kodo?: string };
    if (e.kodo === "conflict") throw new KodoError("conflict", e.message);
    throw new KodoError("invalid", e.code === "ENOENT" ? "No file chooser is available on this system; type the path instead." : "The chooser didn't open; type the path instead.");
  }
}

/**
 * Write an export into a folder the person chose, as kodo-export-<date>.json.
 * It never replaces a file: a second export that day gets -2, -3 and so on.
 */
async function saveExport(k: Kodo, folder: string): Promise<{ path: string }> {
  if (!folder.trim()) throw new KodoError("invalid", "Choose a folder to save the export in.");
  const dir = path.resolve(folder.trim().replace(/^~(?=$|[\\/])/, os.homedir()));
  const stat = await fs.stat(dir).catch(() => null);
  if (!stat?.isDirectory()) throw new KodoError("not_found", `${folder} is not a folder.`, { path: folder });
  const data = JSON.stringify(k.exportData(), null, 2) + "\n";
  const day = new Date().toISOString().slice(0, 10);
  for (let n = 1; n < 100; n++) {
    const file = path.join(dir, `kodo-export-${day}${n === 1 ? "" : `-${n}`}.json`);
    try {
      await fs.writeFile(file, data, { flag: "wx" });
      return { path: file };
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "EEXIST") throw new KodoError("invalid", `Couldn't write to ${folder}.`, { path: folder });
    }
  }
  throw new KodoError("conflict", `Too many exports in ${folder} today.`);
}

/** Read an export file the person chose. */
async function readExport(file: string): Promise<unknown> {
  const p = path.resolve(file.trim().replace(/^~(?=$|[\\/])/, os.homedir()));
  const stat = await fs.stat(p).catch(() => null);
  if (!stat?.isFile()) throw new KodoError("not_found", `${file} is not a file.`, { path: file });
  if (stat.size > MAX_IMPORT_BYTES) throw new KodoError("invalid", `${file} is over ${MAX_IMPORT_BYTES / 1024 / 1024} MB.`);
  try {
    return JSON.parse(await fs.readFile(p, "utf8"));
  } catch {
    throw new KodoError("invalid", `${file} isn't a JSON file.`);
  }
}

export function routes(k: Kodo, opts: { pickFolder?: () => Promise<string | null>; pickFile?: () => Promise<string | null>; mcp?: McpLaunch } = {}): Route[] {
  return [
    route("GET", "/connect", () => ({ mcp: opts.mcp ?? null })),
    // Which AI clients are connected right now, and their latest tool calls.
    route("GET", "/mcp", ({ query }) => k.mcp.status(Number(query.get("limit") ?? 50))),
    route("GET", "/projects", () =>
      k.listProjects().map((p) => ({
        ...p,
        ...k.needsYou(p.id),
        health: k.siteHealth(p.id),
        check: k.projectCheck(p.id),
        top: p.favorite ? k.topTickets(p.id, 3) : [],
      })),
    ),
    route("POST", "/projects", ({ body }) => k.createProject({ name: s(body.name), prefix: body.prefix as string | undefined, repoPaths: body.repoPaths as string[] | undefined }, SOURCE)),
    route("GET", "/projects/:id", ({ params }) => {
      const p = k.project(params.id);
      return { ...p, repos: k.repos(p.id).map((r) => ({ ...r, projects: k.projectsOf(r.id) })), epics: k.epics(p.id) };
    }),
    route("PATCH", "/projects/:id", ({ params, body }) => {
      const extra = Object.keys(body).filter((f) => f !== "favorite");
      if (extra.length) throw new KodoError("unknown_field", `Unknown field: ${extra.join(", ")}. A project's favorite can be changed here.`);
      return k.setFavorite(params.id, body.favorite as boolean, SOURCE);
    }),
    route("POST", "/projects/:id/move", ({ params, body }) => k.moveProject(params.id, { before: body.before as string | undefined, after: body.after as string | undefined, favorite: body.favorite as boolean | undefined }, SOURCE)),
    route("POST", "/projects/:id/opened", ({ params }) => k.markOpened(params.id)),
    route("GET", "/projects/:id/brief", ({ params }) => k.brief(params.id)),
    route("POST", "/projects/:id/archive", ({ params, body }) => k.archiveProject(params.id, body.confirm === true, SOURCE)),
    route("POST", "/projects/:id/repos", ({ params, body }) => k.addRepos(params.id, (body.paths as string[]) ?? [], SOURCE)),
    route("DELETE", "/projects/:id/repos/:repo", ({ params }) => k.removeRepo(params.id, params.repo, SOURCE)),
    route("POST", "/discover", ({ body }) => k.discover(s(body.folder))),
    route("GET", "/projects/:id/board", ({ params, query }) => k.board(params.id, { epic: query.get("epic") ?? undefined, priority: query.get("priority") ?? undefined, repo: query.get("repo") ?? undefined })),
    route("GET", "/projects/:id/code", ({ params, query }) => k.projectCode(params.id, { fetch: query.get("fetch") === "1" })),
    route("GET", "/projects/:id/security", ({ params }) => k.security(params.id)),
    route("GET", "/repos/:id/status", ({ params, query }) => k.repoStatus(params.id, { fetch: query.get("fetch") === "1", commits: 1 })),
    route("POST", "/repos/:id/audit", ({ params }) => k.runAudit(params.id)),
    route("POST", "/repos/:id/check", ({ params }) => k.checkRepo(params.id)),
    route("GET", "/projects/:id/sites", ({ params }) => k.sites(params.id)),
    route("POST", "/projects/:id/sites", ({ params, body }) => k.addSite({ project: params.id, url: s(body.url), label: body.label as string | undefined, form_factor: body.form_factor as string | undefined }, SOURCE)),
    route("POST", "/sites/:id/remove", ({ params, body }) => k.removeSite(params.id, body.confirm === true, SOURCE)),
    route("POST", "/sites/:id/run", ({ params }) => k.runSiteCheck(params.id)),
    route("GET", "/sites/:id/runs", ({ params, query }) => k.siteRuns(params.id, Number(query.get("limit") ?? 30))),
    route("POST", "/tickets", ({ body }) => k.createTicket(body as never, SOURCE)),
    route("GET", "/tickets/:id", ({ params }) => k.view(k.ticket(params.id))),
    route("PATCH", "/tickets/:id", ({ params, body }) => k.updateTicket(params.id, body as never, SOURCE)),
    route("POST", "/tickets/:id/move", ({ params, body }) => k.moveTicket(params.id, body as never, SOURCE)),
    route("POST", "/tickets/:id/archive", ({ params, body }) => k.archiveTicket(params.id, body.confirm === true, SOURCE)),
    route("POST", "/links", ({ body }) => k.link(s(body.from), s(body.to), s(body.kind), SOURCE)),
    route("DELETE", "/links", ({ body }) => k.unlink(s(body.from), s(body.to), s(body.kind), SOURCE)),
    route("POST", "/epics", ({ body }) => k.createEpic(body as never, SOURCE)),
    route("PATCH", "/epics/:id", ({ params, body }) => k.updateEpic(params.id, body as never, SOURCE)),
    route("GET", "/todos", () => k.todoBoard()),
    route("POST", "/todos", ({ body }) => k.addTodo(body as never, SOURCE)),
    route("PATCH", "/todos/:id", ({ params, body }) => k.updateTodo(params.id, body as never, SOURCE)),
    route("POST", "/todos/:id/archive", ({ params, body }) => k.archiveTodo(params.id, body.confirm === true, SOURCE)),
    route("GET", "/ideas", ({ query }) => k.ideas({ project: query.get("project") ?? undefined, tag: query.get("tag") ?? undefined })),
    route("POST", "/ideas", ({ body }) => k.captureIdea(body as never, SOURCE)),
    route("POST", "/ideas/:id/archive", ({ params, body }) => k.archiveIdea(params.id, body.confirm === true, SOURCE)),
    route("GET", "/search", ({ query }) => k.search(query.get("q") ?? "")),
    route("GET", "/activity", ({ query }) => k.listActivity(Number(query.get("limit") ?? 50))),
    route("POST", "/activity/:id/undo", ({ params }) => k.undo(Number(params.id), SOURCE)),
    // Opens the native folder chooser on this machine; the person picks, nothing is read.
    route("POST", "/pick-folder", () => chooser(() => (opts.pickFolder ?? pickFolder)())),
    route("POST", "/pick-file", () => chooser(() => (opts.pickFile ?? pickFile)())),
    // Moving data to another install: the export is a download, the import adds to what's here.
    // The app saves into a folder the person picks, since the desktop webview has no downloads.
    route("GET", "/export", () => k.exportData()),
    route("POST", "/export", ({ body }) => saveExport(k, s(body.folder))),
    route(
      "POST",
      "/import",
      async ({ body }) => {
        const extra = Object.keys(body).filter((f) => !["data", "path", "dry_run", "remap"].includes(f));
        if (extra.length) throw new KodoError("unknown_field", `Unknown field: ${extra.join(", ")}.`);
        if ((body.data === undefined) === (body.path === undefined)) throw new KodoError("invalid", "Send the export as data, or the path of its file.");
        const data = body.path !== undefined ? await readExport(s(body.path)) : body.data;
        return k.importData(data, { dryRun: body.dry_run === true, remap: body.remap }, SOURCE);
      },
      MAX_IMPORT_BYTES,
    ),
    route("GET", "/settings/folders", () => k.getSetting<string[]>("allowed_folders", [])),
    route("PUT", "/settings/folders", ({ body }) => {
      if (!Array.isArray(body.folders)) throw new KodoError("invalid", "folders must be a list of paths.");
      return k.setAllowedFolders(body.folders as string[]);
    }),
    // Whether the desktop app looks for a newer Kodo when it opens. Kept here because
    // the page's own storage goes with its port, which changes at each launch.
    route("GET", "/settings/updates", () => ({ check_at_launch: k.getSetting<boolean>("check_for_updates", true) })),
    route("PUT", "/settings/updates", ({ body }) => {
      if (typeof body.check_at_launch !== "boolean") throw new KodoError("invalid", "check_at_launch must be true or false.");
      k.setSetting("check_for_updates", body.check_at_launch);
      return { check_at_launch: body.check_at_launch };
    }),
  ];
}

const STATUS: Record<string, number> = {
  not_found: 404, invalid: 400, unknown_field: 400, path_not_allowed: 403, repo_in_project: 409,
  blocked: 409, cycle: 409, confirm_required: 400, conflict: 409,
};

function send(res: http.ServerResponse, status: number, data: unknown): void {
  const body = JSON.stringify(data === undefined ? { ok: true } : data);
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  res.end(body);
}

async function readBody(req: http.IncomingMessage, max: number): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > max) throw new KodoError("invalid", `Request body is over ${Math.round(max / 1024 / 1024)} MB.`);
    chunks.push(chunk as Buffer);
  }
  if (!size) return {};
  try {
    const parsed = JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error();
    return parsed as Record<string, unknown>;
  } catch {
    throw new KodoError("invalid", "Body must be a JSON object.");
  }
}

function tokenOk(header: string | undefined, token: string): boolean {
  const got = Buffer.from((header ?? "").replace(/^Bearer\s+/i, ""));
  const want = Buffer.from(token);
  return got.length === want.length && timingSafeEqual(got, want);
}

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml", ".png": "image/png", ".woff2": "font/woff2", ".woff": "font/woff", ".json": "application/json", ".ico": "image/x-icon",
};

/** The web UI's own policy: scripts and styles from this origin only, no eval, no framing. */
export const WEB_CSP = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'";

/**
 * Serve the built web UI from webDir. index.html gets the session token in a
 * meta tag: only this origin can read the page (no CORS), and the Host check
 * keeps rebinding attacks out, so the token stays with the UI.
 */
async function serveStatic(res: http.ServerResponse, webDir: string, pathname: string, token: string): Promise<void> {
  const root = path.resolve(webDir);
  let file = path.resolve(root, `.${decodeURIComponent(pathname)}`);
  if (file !== root && !file.startsWith(root + path.sep)) return send(res, 404, { error: "no_route" });
  let stat = await fs.stat(file).catch(() => null);
  // Client-side routes fall back to the app shell.
  if (!stat?.isFile()) {
    file = path.join(root, "index.html");
    stat = await fs.stat(file).catch(() => null);
    if (!stat) return send(res, 404, { error: "no_ui", message: "The web UI isn't built. Run pnpm -r build." });
  }
  const ext = path.extname(file);
  const headers: Record<string, string> = {
    "content-type": TYPES[ext] ?? "application/octet-stream",
    "x-content-type-options": "nosniff",
    "referrer-policy": "no-referrer",
  };
  if (ext === ".html") {
    const html = (await fs.readFile(file, "utf8")).replace("<!--kodo-token-->", `<meta name="kodo-token" content="${token}">`);
    res.writeHead(200, { ...headers, "content-security-policy": WEB_CSP, "cache-control": "no-store" });
    return void res.end(html);
  }
  res.writeHead(200, { ...headers, "cache-control": "public, max-age=31536000, immutable" });
  res.end(await fs.readFile(file));
}

export async function startApi(
  k: Kodo,
  opts: { port?: number; token?: string; origin?: string; webDir?: string; pickFolder?: () => Promise<string | null>; pickFile?: () => Promise<string | null>; mcp?: McpLaunch } = {},
): Promise<ApiServer> {
  const token = opts.token ?? randomBytes(32).toString("base64url");
  const table = routes(k, opts);
  let port = 0;

  const server = http.createServer(async (req, res) => {
    // The Tauri webview's origin, when given, may call us cross-origin.
    if (opts.origin && req.headers.origin === opts.origin) {
      res.setHeader("access-control-allow-origin", opts.origin);
      res.setHeader("access-control-allow-headers", "authorization, content-type");
      res.setHeader("access-control-allow-methods", "GET, POST, PATCH, PUT, DELETE");
      res.setHeader("vary", "origin");
    }
    if (req.headers.host !== `127.0.0.1:${port}` && req.headers.host !== `localhost:${port}`) return send(res, 421, { error: "bad_host" });
    if (req.method === "OPTIONS") return send(res, 204, undefined);
    const url = new URL(req.url ?? "/", `http://127.0.0.1:${port}`);
    // With the UI served here, the API lives under /api; without it, at the root as well.
    if (opts.webDir && !url.pathname.startsWith("/api/")) {
      if (req.method !== "GET") return send(res, 404, { error: "no_route" });
      return serveStatic(res, opts.webDir, url.pathname, token);
    }
    if (url.pathname.startsWith("/api/")) url.pathname = url.pathname.slice(4);
    // EventSource can't set headers, so /events also takes the token as a query parameter.
    const auth = url.pathname === "/events" ? `Bearer ${url.searchParams.get("token") ?? ""}` : req.headers.authorization;
    if (!tokenOk(auth, token)) return send(res, 401, { error: "unauthorized" });

    if (url.pathname === "/events" && req.method === "GET") {
      res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store", connection: "keep-alive" });
      res.write(": connected\n\n");
      const onChange = (e: ChangeEvent) => res.write(`event: change\ndata: ${JSON.stringify(e)}\n\n`);
      k.events.on("change", onChange);
      const ping = setInterval(() => res.write(": ping\n\n"), 25_000);
      req.on("close", () => {
        clearInterval(ping);
        k.events.off("change", onChange);
      });
      return;
    }

    for (const r of table) {
      if (r.method !== req.method) continue;
      const m = r.pattern.exec(url.pathname);
      if (!m) continue;
      try {
        const params = Object.fromEntries(r.keys.map((key, i) => [key, decodeURIComponent(m[i + 1])]));
        const body = req.method === "GET" ? {} : await readBody(req, r.maxBody);
        return send(res, 200, await r.handler({ params, query: url.searchParams, body }));
      } catch (err) {
        if (err instanceof KodoError) return send(res, STATUS[err.code] ?? 400, { error: err.code, message: err.message, details: err.details });
        return send(res, 500, { error: "internal", message: "Something went wrong in the Kodo core." });
      }
    }
    send(res, 404, { error: "no_route" });
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(opts.port ?? 0, "127.0.0.1", () => resolve());
  });
  port = (server.address() as AddressInfo).port;
  return {
    url: `http://127.0.0.1:${port}`,
    port,
    token,
    close: () => new Promise((resolve) => {
      server.closeAllConnections();
      server.close(() => resolve());
    }),
  };
}
