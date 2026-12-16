import { randomBytes, timingSafeEqual } from "node:crypto";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { KodoError } from "./errors.js";
import type { ChangeEvent, Kodo, Source } from "./kodo.js";

/**
 * The desktop app's API. Loopback only, a fresh bearer token per launch, and
 * the Host header must name this server, which stops other local pages and
 * DNS-rebinding from reaching it. Bodies are JSON, capped at 1 MB.
 */
export interface ApiServer {
  url: string;
  port: number;
  token: string;
  close: () => Promise<void>;
}

type Handler = (ctx: { params: Record<string, string>; query: URLSearchParams; body: Record<string, unknown> }) => unknown | Promise<unknown>;
interface Route { method: string; pattern: RegExp; keys: string[]; handler: Handler }

const MAX_BODY = 1024 * 1024;
const SOURCE: Source = "ui";

function route(method: string, path: string, handler: Handler): Route {
  const keys: string[] = [];
  const pattern = new RegExp("^" + path.replace(/:([a-z]+)/g, (_, k: string) => (keys.push(k), "([^/]+)")) + "$");
  return { method, pattern, keys, handler };
}

function s(v: unknown): string {
  return typeof v === "string" ? v : "";
}

export function routes(k: Kodo): Route[] {
  return [
    route("GET", "/projects", () => k.listProjects().map((p) => ({ ...p, ...k.needsYou(p.id) }))),
    route("POST", "/projects", ({ body }) => k.createProject({ name: s(body.name), prefix: body.prefix as string | undefined, repoPaths: body.repoPaths as string[] | undefined }, SOURCE)),
    route("GET", "/projects/:id", ({ params }) => {
      const p = k.project(params.id);
      return { ...p, repos: k.repos(p.id).map((r) => ({ ...r, projects: k.projectsOf(r.id) })), epics: k.epics(p.id) };
    }),
    route("POST", "/projects/:id/archive", ({ params, body }) => k.archiveProject(params.id, body.confirm === true, SOURCE)),
    route("POST", "/projects/:id/repos", ({ params, body }) => k.addRepos(params.id, (body.paths as string[]) ?? [], SOURCE)),
    route("DELETE", "/projects/:id/repos/:repo", ({ params }) => k.removeRepo(params.id, params.repo, SOURCE)),
    route("POST", "/discover", ({ body }) => k.discover(s(body.folder))),
    route("GET", "/projects/:id/board", ({ params, query }) => k.board(params.id, { epic: query.get("epic") ?? undefined, priority: query.get("priority") ?? undefined, repo: query.get("repo") ?? undefined })),
    route("GET", "/projects/:id/code", ({ params, query }) => k.projectCode(params.id, { fetch: query.get("fetch") === "1" })),
    route("GET", "/projects/:id/security", ({ params }) => k.security(params.id)),
    route("POST", "/repos/:id/audit", ({ params }) => k.runAudit(params.id)),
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
    route("GET", "/settings/folders", () => k.getSetting<string[]>("allowed_folders", [])),
    route("PUT", "/settings/folders", ({ body }) => {
      const folders = Array.isArray(body.folders) ? body.folders.filter((f): f is string => typeof f === "string") : [];
      k.setSetting("allowed_folders", folders);
      return folders;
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

async function readBody(req: http.IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > MAX_BODY) throw new KodoError("invalid", "Request body is over 1 MB.");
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

export async function startApi(k: Kodo, opts: { port?: number; token?: string; origin?: string } = {}): Promise<ApiServer> {
  const token = opts.token ?? randomBytes(32).toString("base64url");
  const table = routes(k);
  let port = 0;

  const server = http.createServer(async (req, res) => {
    // The Tauri webview's origin, when given, may call us cross-origin.
    if (opts.origin && req.headers.origin === opts.origin) {
      res.setHeader("access-control-allow-origin", opts.origin);
      res.setHeader("access-control-allow-headers", "authorization, content-type");
      res.setHeader("access-control-allow-methods", "GET, POST, PATCH, PUT, DELETE");
      res.setHeader("vary", "origin");
    }
    if (req.headers.host !== `127.0.0.1:${port}`) return send(res, 421, { error: "bad_host" });
    if (req.method === "OPTIONS") return send(res, 204, undefined);
    const url = new URL(req.url ?? "/", `http://127.0.0.1:${port}`);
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
        const body = req.method === "GET" ? {} : await readBody(req);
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
