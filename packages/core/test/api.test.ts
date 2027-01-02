import assert from "node:assert/strict";
import http from "node:http";
import { after, describe, it } from "node:test";
import { startApi } from "../src/api.js";
import { cleanup, kodo, makeRepo, PERSONAL } from "./helpers/fixtures.js";

after(cleanup);

function raw(port: number, opts: { method?: string; path: string; host?: string; token?: string; body?: unknown }): Promise<{ status: number; json: any }> {
  return new Promise((resolve, reject) => {
    const data = opts.body === undefined ? undefined : JSON.stringify(opts.body);
    const req = http.request(
      { host: "127.0.0.1", port, method: opts.method ?? "GET", path: opts.path, headers: { host: opts.host ?? `127.0.0.1:${port}`, ...(opts.token ? { authorization: `Bearer ${opts.token}` } : {}), ...(data ? { "content-type": "application/json" } : {}) } },
      (res) => {
        let buf = "";
        res.on("data", (c) => (buf += c));
        res.on("end", () => {
          let json: unknown = null;
          try {
            json = buf ? JSON.parse(buf) : null;
          } catch {
            json = buf;
          }
          resolve({ status: res.statusCode ?? 0, json, headers: res.headers } as never);
        });
      },
    );
    req.on("error", reject);
    if (data) req.write(data);
    req.end();
  });
}

describe("loopback API", async () => {
  const { k } = kodo();
  const api = await startApi(k);
  after(() => api.close());

  it("binds 127.0.0.1 only", () => {
    assert.match(api.url, /^http:\/\/127\.0\.0\.1:\d+$/);
  });

  it("refuses requests without the token or with another Host", async () => {
    assert.equal((await raw(api.port, { path: "/projects" })).status, 401);
    assert.equal((await raw(api.port, { path: "/projects", token: "wrong" })).status, 401);
    assert.equal((await raw(api.port, { path: "/projects", token: api.token, host: "evil.example" })).status, 421);
    assert.equal((await raw(api.port, { path: "/projects", token: api.token, host: `localhost.evil.example:${api.port}` })).status, 421);
    assert.equal((await raw(api.port, { path: "/projects", token: api.token, host: `127.0.0.1:${api.port + 1}` })).status, 421);
    assert.equal((await raw(api.port, { path: "/projects", token: api.token, host: `localhost:${api.port}` })).status, 200);
  });

  it("creates a project and ticket and maps core errors to status codes", async () => {
    const t = api.token;
    assert.equal((await raw(api.port, { method: "POST", path: "/projects", token: t, body: { name: "Api" } })).status, 200);
    const created = await raw(api.port, { method: "POST", path: "/tickets", token: t, body: { project: "api", title: "From the UI" } });
    assert.equal(created.json.key, "API-1");
    const board = await raw(api.port, { path: "/projects/api/board", token: t });
    assert.equal(board.json.columns[0].tickets[0].title, "From the UI");
    const bad = await raw(api.port, { method: "POST", path: "/tickets/API-1/move", token: t, body: { column: "Nowhere" } });
    assert.equal(bad.status, 404);
    assert.equal(bad.json.error, "not_found");
    assert.equal((await raw(api.port, { method: "POST", path: "/tickets/API-1/archive", token: t, body: {} })).json.error, "confirm_required");
    assert.equal(k.listActivity(1)[0].source, "ui");
  });

  it("remembers whether the desktop app looks for updates when it opens, on unless turned off", async () => {
    const path = "/settings/updates";
    assert.deepEqual((await raw(api.port, { path, token: api.token })).json, { check_at_launch: true });
    assert.equal((await raw(api.port, { method: "PUT", path, token: api.token, body: { check_at_launch: "no" } })).status, 400);
    await raw(api.port, { method: "PUT", path, token: api.token, body: { check_at_launch: false } });
    assert.deepEqual((await raw(api.port, { path, token: api.token })).json, { check_at_launch: false });
  });

  it("reads one repo's status, with personal fields kept out", async () => {
    const { k: k2, root } = kodo();
    const api2 = await startApi(k2);
    try {
      const dir = makeRepo(root, "solo");
      await k2.createProject({ name: "Solo", repoPaths: [dir] }, "ui");
      const repo = k2.repos(k2.project("solo").id)[0];
      const got = await raw(api2.port, { path: `/repos/${repo.id}/status`, token: api2.token });
      assert.equal(got.status, 200);
      assert.equal(got.json.git.branch, "main");
      assert.equal(got.json.commits.length, 1);
      const text = JSON.stringify(got.json);
      for (const p of PERSONAL) assert.ok(!text.includes(p), p);
      assert.equal((await raw(api2.port, { path: "/repos/nope/status", token: api2.token })).status, 404);
    } finally {
      api2.close();
    }
  });

  it("says how to start this install's MCP server, or that it doesn't know", async () => {
    assert.deepEqual((await raw(api.port, { path: "/connect", token: api.token })).json, { mcp: null });
    const { k: k2 } = kodo();
    const api2 = await startApi(k2, { mcp: { command: "/usr/bin/node", args: ["/app/runtime/mcp/kodo-mcp.mjs"] } });
    try {
      assert.deepEqual((await raw(api2.port, { path: "/connect", token: api2.token })).json, { mcp: { command: "/usr/bin/node", args: ["/app/runtime/mcp/kodo-mcp.mjs"] } });
    } finally {
      api2.close();
    }
  });

  it("adds a site, runs it and lists runs; project cards carry the health", async () => {
    const { k: k3 } = kodo({
      collectors: {
        lighthouse: async () => ({ scores: { performance: 88, accessibility: 100, "best-practices": 96, seo: 91 }, audits: [], metrics: {}, formFactor: "mobile", durationMs: 5 }),
      },
    });
    const api3 = await startApi(k3);
    try {
      const p = await k3.createProject({ name: "Site" }, "ui");
      const bad = await raw(api3.port, { method: "POST", path: `/projects/${p.id}/sites`, token: api3.token, body: { url: "file:///etc/passwd" } });
      assert.equal(bad.status, 400);
      const added = await raw(api3.port, { method: "POST", path: `/projects/${p.id}/sites`, token: api3.token, body: { url: "http://localhost:5173", label: "Dev" } });
      assert.equal(added.status, 200);
      const run = await raw(api3.port, { method: "POST", path: `/sites/${added.json.id}/run`, token: api3.token });
      assert.equal(run.json.latest.scores.performance, 88);
      const runs = await raw(api3.port, { path: `/sites/${added.json.id}/runs`, token: api3.token });
      assert.equal(runs.json.length, 1);
      const projects = await raw(api3.port, { path: "/projects", token: api3.token });
      assert.deepEqual(projects.json[0].health.scores, { performance: 88, accessibility: 100, "best-practices": 96, seo: 91 });
      const removed = await raw(api3.port, { method: "POST", path: `/sites/${added.json.id}/remove`, token: api3.token, body: { confirm: true } });
      assert.equal(removed.status < 300, true);
      assert.equal((await raw(api3.port, { path: `/projects/${p.id}/sites`, token: api3.token })).json.length, 0);
    } finally {
      api3.close();
    }
  });

  it("stars a project, marks it opened, and puts its top tickets on the card", async () => {
    const t = api.token;
    await raw(api.port, { method: "POST", path: "/projects", token: t, body: { name: "Fav" } });
    await raw(api.port, { method: "POST", path: "/tickets", token: t, body: { project: "fav", title: "Urgent", priority: "high" } });
    const bad = await raw(api.port, { method: "PATCH", path: "/projects/fav", token: t, body: { name: "Renamed" } });
    assert.equal(bad.status, 400);
    const starred = await raw(api.port, { method: "PATCH", path: "/projects/fav", token: t, body: { favorite: true } });
    assert.equal(starred.json.favorite, 1);
    const opened = await raw(api.port, { method: "POST", path: "/projects/fav/opened", token: t });
    assert.ok(opened.json.last_opened_at);
    const list = await raw(api.port, { path: "/projects", token: t });
    assert.equal(list.json[0].name, "Fav", "favourites first");
    assert.deepEqual(list.json[0].top.map((x: { title: string }) => x.title), ["Urgent"]);
    assert.equal(list.json[0].check, null);
    assert.deepEqual(list.json.find((p: { name: string }) => p.name !== "Fav").top, []);
  });

  it("gives a project's handoff brief as Markdown", async () => {
    const t = api.token;
    const brief = await raw(api.port, { path: "/projects/fav/brief", token: t });
    assert.equal(brief.status, 200);
    assert.match(brief.json.markdown, /^# Fav \(FAV\): Kodo brief/);
    assert.match(brief.json.markdown, /## Up next\n- FAV-1 Urgent \[high\]/);
    assert.equal((await raw(api.port, { path: "/projects/fav/brief" })).status, 401, "needs the token");
  });

  it("streams change events", async () => {
    const got = await new Promise<string>((resolve, reject) => {
      const req = http.get({ host: "127.0.0.1", port: api.port, path: `/events?token=${api.token}`, headers: { host: `127.0.0.1:${api.port}` } }, (res) => {
        let buf = "";
        res.on("data", (c) => {
          buf += c;
          if (buf.includes("event: change")) {
            req.destroy();
            resolve(buf);
          }
        });
        setTimeout(() => k.captureIdea({ text: "live" }, "claude"), 50);
      });
      req.on("error", (e) => (e.message.includes("aborted") || (e as NodeJS.ErrnoException).code === "ECONNRESET" ? undefined : reject(e)));
    });
    assert.match(got, /"entity":"idea"/);
    assert.match(got, /"source":"claude"/);
  });
});

describe("serving the web UI", async () => {
  const { k } = kodo();
  const fs = await import("node:fs");
  const outer = (await import("./helpers/fixtures.js")).tempDir();
  const web = `${outer}/web`;
  fs.mkdirSync(`${web}/assets`, { recursive: true });
  fs.writeFileSync(`${web}/index.html`, "<head><!--kodo-token--></head>");
  fs.writeFileSync(`${web}/assets/app.js`, "console.log(1)");
  fs.writeFileSync(`${web}/../secret.txt`, "nope");
  const api = await startApi(k, { webDir: web });
  after(() => api.close());

  it("serves the shell with the token in a meta tag, under a strict CSP, without auth", async () => {
    const r = (await raw(api.port, { path: "/" })) as unknown as { status: number; json: string; headers: Record<string, string> };
    assert.equal(r.status, 200);
    assert.ok(r.json.includes(`<meta name="kodo-token" content="${api.token}">`));
    assert.match(r.headers["content-security-policy"], /script-src 'self';/);
    assert.ok(!r.headers["content-security-policy"].includes("unsafe-eval"));
    assert.equal((await raw(api.port, { path: "/board/anything" })).status, 200, "client routes fall back to the shell");
    assert.equal((await raw(api.port, { path: "/assets/app.js" })).status, 200);
  });

  it("puts the API under /api, still behind the token and the Host check", async () => {
    assert.equal((await raw(api.port, { path: "/api/projects" })).status, 401);
    assert.equal((await raw(api.port, { path: "/api/projects", token: api.token })).status, 200);
    assert.equal((await raw(api.port, { path: "/", host: "evil.example" })).status, 421);
  });

  it("never serves a file outside the web folder", async () => {
    for (const p of ["/../secret.txt", "/%2e%2e/secret.txt", "/assets/..%2f..%2fsecret.txt"]) {
      const r = (await raw(api.port, { path: p })) as unknown as { json: string };
      assert.ok(!String(r.json).includes("nope"), p);
    }
  });
});

describe("folder chooser", async () => {
  const { k } = kodo();
  const api = await startApi(k, { pickFolder: async () => "/Users/me/code" });
  after(() => api.close());
  it("returns the picked path, behind the token", async () => {
    assert.equal((await raw(api.port, { method: "POST", path: "/pick-folder" })).status, 401);
    const r = await raw(api.port, { method: "POST", path: "/pick-folder", token: api.token });
    assert.deepEqual(r.json, { path: "/Users/me/code" });
  });
});

describe("export and import over the API", async () => {
  const { k } = kodo();
  const api = await startApi(k);
  after(() => api.close());

  it("exports to JSON and imports a file over 1 MB, checking first with a dry run", async () => {
    await k.createProject({ name: "Big" }, "ui");
    for (let i = 0; i < 80; i++) k.createTicket({ project: "big", title: `Long notes ${i}`, body: "x".repeat(19_000) }, "ui");
    const file = (await raw(api.port, { path: "/export", token: api.token })).json;
    assert.equal(file.kodo_export, 1);

    const { k: other } = kodo();
    const api2 = await startApi(other);
    try {
      const dry = await raw(api2.port, { method: "POST", path: "/import", token: api2.token, body: { data: file, dry_run: true } });
      assert.equal(dry.status, 200);
      assert.equal(dry.json.tickets, 80);
      assert.equal(other.listProjects().length, 0);
      const done = await raw(api2.port, { method: "POST", path: "/import", token: api2.token, body: { data: file } });
      assert.equal(done.json.projects.added, 1);
      assert.equal(other.ticket("BIG-80").body.length, 19_000);
      assert.equal((await raw(api2.port, { method: "POST", path: "/import", token: api2.token, body: { data: file, wipe: true } })).status, 400);
      // Other routes keep the 1 MB cap.
      assert.equal((await raw(api2.port, { method: "POST", path: "/ideas", token: api2.token, body: { text: "x".repeat(1_100_000) } })).status, 400);
    } finally {
      await api2.close();
    }
  });
});

describe("saving and reading export files", async () => {
  const { k, root } = kodo();
  const api = await startApi(k, { pickFile: async () => "/chosen/kodo.json" });
  after(() => api.close());

  it("saves into a chosen folder without replacing a file, and imports from a path", async () => {
    await k.createProject({ name: "Saved" }, "ui");
    const first = await raw(api.port, { method: "POST", path: "/export", token: api.token, body: { folder: root } });
    const second = await raw(api.port, { method: "POST", path: "/export", token: api.token, body: { folder: root } });
    assert.match(first.json.path, /kodo-export-\d{4}-\d\d-\d\d\.json$/);
    assert.match(second.json.path, /-2\.json$/);
    assert.equal((await raw(api.port, { method: "POST", path: "/export", token: api.token, body: { folder: `${root}/missing` } })).status, 404);

    const { k: other } = kodo();
    const api2 = await startApi(other);
    try {
      const dry = await raw(api2.port, { method: "POST", path: "/import", token: api2.token, body: { path: first.json.path, dry_run: true } });
      assert.equal(dry.json.projects.added, 1);
      assert.equal((await raw(api2.port, { method: "POST", path: "/import", token: api2.token, body: { path: `${root}/none.json` } })).status, 404);
      assert.equal((await raw(api2.port, { method: "POST", path: "/import", token: api2.token, body: {} })).status, 400);
    } finally {
      await api2.close();
    }
    assert.deepEqual((await raw(api.port, { method: "POST", path: "/pick-file", token: api.token })).json, { path: "/chosen/kodo.json" });
  });
});
