import assert from "node:assert/strict";
import http from "node:http";
import { after, describe, it } from "node:test";
import { startApi } from "../src/api.js";
import { cleanup, kodo } from "./helpers/fixtures.js";

after(cleanup);

function raw(port: number, opts: { method?: string; path: string; host?: string; token?: string; body?: unknown }): Promise<{ status: number; json: any }> {
  return new Promise((resolve, reject) => {
    const data = opts.body === undefined ? undefined : JSON.stringify(opts.body);
    const req = http.request(
      { host: "127.0.0.1", port, method: opts.method ?? "GET", path: opts.path, headers: { host: opts.host ?? `127.0.0.1:${port}`, ...(opts.token ? { authorization: `Bearer ${opts.token}` } : {}), ...(data ? { "content-type": "application/json" } : {}) } },
      (res) => {
        let buf = "";
        res.on("data", (c) => (buf += c));
        res.on("end", () => resolve({ status: res.statusCode ?? 0, json: buf ? JSON.parse(buf) : null }));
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
    assert.equal((await raw(api.port, { path: "/projects", token: api.token, host: `localhost:${api.port}` })).status, 421);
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
