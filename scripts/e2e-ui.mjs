#!/usr/bin/env node
// `pnpm e2e:ui`: the web UI in a real browser, graded against ACCEPTANCE §7.
//
// Starts its own core on a free port with a temporary database and temporary
// git repos (nothing of yours is read), then, at desktop and phone widths:
//   - runs axe (WCAG 2.0/2.1 A and AA) on every page, dialog and drawer
//   - tabs through the Projects page and the board and checks each focused
//     control shows the 2px vermilion ring
//   - checks the skip link, that a new page moves focus to its heading, and
//     that a card moves between columns from the keyboard and is announced
// Exits non-zero on any failure. Build first (`pnpm -r build`).
//
// The browser is the system's Chrome or Chromium, through playwright-core (no
// download). CHROME_PATH overrides where to find it.

import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright-core");
const mcpRequire = createRequire(path.join(path.dirname(path.dirname(fileURLToPath(import.meta.url))), "packages/mcp/package.json"));
const { Client } = await import(mcpRequire.resolve("@modelcontextprotocol/sdk/client/index.js"));
const { StdioClientTransport } = await import(mcpRequire.resolve("@modelcontextprotocol/sdk/client/stdio.js"));
const AXE = require.resolve("axe-core/axe.min.js");

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const web = path.join(root, "apps/web/dist");
const sidecar = path.join(root, "packages/core/dist/sidecar.js");
if (!fs.existsSync(path.join(web, "index.html")) || !fs.existsSync(sidecar)) {
  console.error("Build first: pnpm -r build");
  process.exit(1);
}

const failures = [];
const fail = (msg) => {
  failures.push(msg);
  console.log(`  FAIL ${msg}`);
};
const ok = (msg) => console.log(`  ok   ${msg}`);

// ---------- a world to test in ----------

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "kodo-e2e-ui-")));
const code = path.join(tmp, "code");
const gitEnv = { ...process.env, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null", GIT_AUTHOR_NAME: "Test", GIT_AUTHOR_EMAIL: "test@example.invalid", GIT_COMMITTER_NAME: "Test", GIT_COMMITTER_EMAIL: "test@example.invalid" };
for (const name of ["billing-service-with-a-long-name", "web"]) {
  const dir = path.join(code, name);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "package.json"), JSON.stringify({ name, version: "1.0.0" }));
  for (const args of [["init", "-q", "-b", "main"], ["add", "."], ["commit", "-q", "-m", "Initial commit"]]) execFileSync("git", args, { cwd: dir, env: gitEnv });
}

function chrome() {
  const candidates = [
    process.env.CHROME_PATH,
    "/opt/pw-browsers/chromium",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  ];
  const found = candidates.find((p) => p && fs.existsSync(p));
  if (!found) throw new Error("No Chrome found. Set CHROME_PATH.");
  return found;
}

// The core runs Lighthouse with the same Chrome.
const core = spawn(process.execPath, ["--no-warnings=ExperimentalWarning", sidecar], {
  env: { ...process.env, CHROME_PATH: chrome(), KODO_PORT: "0", KODO_WEB_DIR: web, KODO_DATA_DIR: path.join(tmp, "data") },
  stdio: ["ignore", "pipe", "inherit"],
});
// However this script ends, the core it started goes with it.
process.on("exit", () => core.kill());
const { url, token } = await new Promise((resolve, reject) => {
  createInterface({ input: core.stdout }).once("line", (l) => resolve(JSON.parse(l)));
  core.once("exit", (c) => reject(new Error(`core exited ${c}`)));
});

async function api(method, p, body) {
  const res = await fetch(`${url}/api${p}`, { method, headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  if (!res.ok) throw new Error(`${method} ${p}: ${res.status} ${await res.text()}`);
  return res.status === 204 ? null : res.json();
}

await api("PUT", "/settings/folders", { folders: [code] });
const project = await api("POST", "/projects", { name: "Billing platform", prefix: "BILL", repoPaths: [path.join(code, "billing-service-with-a-long-name"), path.join(code, "web")] });
await api("POST", "/projects", { name: "Web", repoPaths: [path.join(code, "web")] });
const epic = await api("POST", "/epics", { project: project.id, title: "Invoices" });
await api("POST", "/tickets", { project: project.id, title: "Fix duplicate webhook handling when two events for one invoice arrive together", priority: "high", epic: epic.id, repo: "web" });
await api("POST", "/tickets", { project: project.id, title: "Pick a licence", needs_you: true });
await api("POST", "/links", { from: "BILL-1", to: "BILL-2", kind: "blocks" });
await api("POST", "/todos", { title: "Renew the domain", due: "2020-01-01" });
await api("POST", "/ideas", { text: "Graph of what blocks what #ux" });

// Site health: Lighthouse, for real, against Kodo's own page, and a site that isn't running.
const self = await api("POST", `/projects/${project.id}/sites`, { url: `${url}/`, label: "Kodo itself" });
await api("POST", `/projects/${project.id}/sites`, { url: "http://127.0.0.1:9/", label: "Down" });
const scored = await api("POST", `/sites/${self.id}/run`);
if (scored.latest && !scored.latest.error && Object.values(scored.latest.scores).every((v) => typeof v === "number")) {
  ok(`Lighthouse scored Kodo's page: ${Object.entries(scored.latest.scores).map(([k, v]) => `${k} ${v}`).join(", ")}`);
} else fail(`Lighthouse did not score Kodo's page: ${scored.latest?.error ?? "no run"}`);

// ---------- the browser ----------


const browser = await chromium.launch({ executablePath: chrome(), args: ["--no-sandbox"] });
// axe is injected as an inline script, which the UI's CSP rightly refuses.
const context = await browser.newContext({ bypassCSP: true, reducedMotion: "reduce" });
const TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"];

async function axe(page, where) {
  await page.addScriptTag({ path: AXE });
  const result = await page.evaluate((tags) => window.axe.run(document, { runOnly: { type: "tag", values: tags }, resultTypes: ["violations"] }), TAGS);
  if (result.violations.length === 0) return ok(`axe: ${where}`);
  for (const v of result.violations) {
    fail(`axe ${where}: ${v.id} (${v.impact}) ${v.help}, ${v.nodes.length} node(s): ${v.nodes.slice(0, 3).map((n) => n.target.join(" ")).join(" | ")}`);
  }
}

/** The focus ring is a 2px solid vermilion outline on the control, or on the cell a stretched link fills. */
async function ringOnFocus(page) {
  return page.evaluate(() => {
    const el = document.activeElement;
    if (!el || el === document.body) return { ok: false, what: "nothing focused" };
    const target = el.matches(".cell-link") ? el.closest(".cell") : el;
    const s = getComputedStyle(target);
    const what = `${el.tagName.toLowerCase()}${el.className ? "." + String(el.className).split(" ")[0] : ""} "${(el.getAttribute("aria-label") || el.textContent || "").trim().slice(0, 30)}"`;
    return { ok: s.outlineStyle === "solid" && parseFloat(s.outlineWidth) >= 2 && s.outlineColor === "rgb(250, 54, 0)", what, outline: `${s.outlineWidth} ${s.outlineStyle} ${s.outlineColor}` };
  });
}

async function tabRing(page, where, steps) {
  let bad = 0;
  for (let i = 0; i < steps; i++) {
    await page.keyboard.press("Tab");
    const r = await ringOnFocus(page);
    if (!r.ok) {
      bad++;
      fail(`focus ring ${where}, stop ${i + 1}: ${r.what} has ${r.outline ?? "no outline"}`);
    }
  }
  if (!bad) ok(`focus ring on ${steps} Tab stops: ${where}`);
}

const nav = (page, name) => page.getByRole("navigation", { name: "Main" }).getByRole("button", { name, exact: true }).click();

for (const [label, viewport] of [["desktop", { width: 1440, height: 900 }], ["phone", { width: 390, height: 844 }]]) {
  console.log(`\n${label} ${viewport.width}x${viewport.height}`);
  const page = await context.newPage();
  await page.setViewportSize(viewport);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  await page.goto(url);
  await page.getByRole("heading", { name: "Projects", exact: true }).waitFor();

  // Skip link first, then it lands on main.
  await page.keyboard.press("Tab");
  if ((await page.evaluate(() => document.activeElement?.textContent)) === "Skip to content") ok("first Tab stop is the skip link");
  else fail("first Tab stop is not the skip link");
  await page.keyboard.press("Enter");
  if (await page.evaluate(() => document.activeElement?.id === "main")) ok("skip link moves focus to the content");
  else fail("skip link does not move focus to the content");

  await page.getByRole("button", { name: "Run checks" }).click();
  await page.getByRole("button", { name: "Run checks" }).waitFor({ timeout: 240_000 });
  const slot = (await page.locator("article", { hasText: "Billing platform" }).locator(".slot").innerText()).replace(/\s+/g, " ");
  if (/perf/i.test(slot) && /1 failed/i.test(slot) && !/lowest of/i.test(slot)) ok(`the card shows site health: "${slot}"`);
  else fail(`the card's site health reads "${slot}"`);
  // The core keeps each check, so after a reload the card still has it, with when it ran.
  await page.reload();
  await page.getByRole("heading", { name: "Projects", exact: true }).waitFor();
  await page.locator("article", { hasText: "Billing platform" }).locator(".check").waitFor({ timeout: 5000 }).catch(() => {});
  if (/checked/.test(await page.locator("article", { hasText: "Billing platform" }).locator(".check").innerText().catch(() => ""))) ok("the card keeps the stored check and says when it ran");
  else fail("the card does not show the stored check");

  if (label === "desktop") {
    // Projects are reordered from the keyboard, and the order is kept.
    await page.getByRole("button", { name: "Web", exact: true }).focus();
    await page.keyboard.press("Alt+ArrowLeft");
    await page.waitForFunction(() => document.querySelector("article .cell-link")?.textContent === "Web", null, { timeout: 8000 }).catch(() => {});
    const order = await page.locator("article .cell-link").allInnerTexts();
    const focusedWeb = await page.evaluate(() => document.activeElement?.textContent === "Web");
    if (order[0] === "Web" && focusedWeb && (await api("GET", "/projects"))[0].name === "Web") ok("Alt+Left moves a project card earlier, keeps focus on it, and the order is saved");
    else fail(`keyboard reorder: order ${order.join(", ")}, focus on Web=${focusedWeb}, said "${await page.locator('[aria-live="polite"]').innerText()}", saved ${(await api("GET", "/projects")).map((p) => p.name).join(", ")}`);

    // A pinned project is listed first, with its top tickets.
    const starBtn = page.getByRole("button", { name: "Pin Billing platform" });
    await starBtn.click();
    await page.locator("article").first().getByText("Top tickets").waitFor({ timeout: 5000 }).catch(() => {});
    const first = await page.locator("article").first().innerText();
    if ((await starBtn.getAttribute("aria-pressed")) === "true" && /Billing platform/.test(first) && /BILL-1/.test(first)) ok("a pinned project goes first, with its top tickets");
    else fail(`pinning: pressed=${await starBtn.getAttribute("aria-pressed")}, first card reads "${first.replace(/\s+/g, " ").slice(0, 120)}"`);
    if (/pinned/.test(await page.locator('[aria-live="polite"]').innerText())) ok("pinning is announced");
    else fail("pinning was not announced");
    if ((await page.getByRole("heading", { name: /^Pinned/ }).count()) && (await page.getByRole("region", { name: /^Pinned/ }).locator("article").count()) === 1) ok("pinned projects get their own row, under a Pinned heading");
    else fail("there is no separate Pinned row");

    // Dragging a card into the Pinned row pins it.
    const web = await page.locator("article", { hasText: "Web" }).filter({ hasNotText: "Billing" }).boundingBox();
    const bill = await page.getByRole("region", { name: /^Pinned/ }).locator("article").first().boundingBox();
    await page.mouse.move(web.x + 150, web.y + 120);
    await page.mouse.down();
    for (let i = 1; i <= 12; i++) await page.mouse.move(web.x + 150 + ((bill.x + 150 - web.x - 150) * i) / 12, web.y + 120 + ((bill.y + 120 - web.y - 120) * i) / 12);
    await page.mouse.up();
    await page.getByRole("region", { name: /^Pinned/ }).locator("article", { hasText: "Web" }).waitFor({ timeout: 5000 }).then(
      () => ok("dragging a card into the Pinned row pins it"),
      () => fail("dragging a card into the Pinned row did not pin it"),
    );
    // Every project is pinned now: the other row stays as a drop target, under its own name.
    if (await page.getByRole("heading", { name: /^Other projects/ }).count()) ok("with everything pinned, the other row is still there to drop into");
    else fail("the other row disappeared when every project was pinned");
    // Leave the phone pass the same start: nothing pinned.
    for (const p of await api("GET", "/projects")) if (p.favorite) await api("PATCH", `/projects/${p.id}`, { favorite: false });
    await page.reload();
    await page.getByRole("heading", { name: "Projects", exact: true }).waitFor();
  }
  await axe(page, `${label} projects`);
  if (label === "desktop") {
    // Skip link, five sections, Run checks, Add project, one link per project.
    await page.locator(".skip").focus();
    await tabRing(page, "projects", 9);
  }

  await page.getByRole("button", { name: "Add project" }).first().click();
  await page.getByRole("dialog", { name: "Add project" }).waitFor();
  await page.getByLabel("Folder").fill(code);
  await page.getByRole("button", { name: "Find repos" }).click();
  await page.getByText("billing-service-with-a-long-name").first().waitFor();
  await axe(page, `${label} add project dialog`);
  await page.keyboard.press("Escape");
  if (await page.getByRole("dialog").count()) fail("Escape does not close the dialog");
  else ok("Escape closes the dialog");

  // A new page moves focus to its heading.
  await nav(page, "Todos");
  await page.getByRole("heading", { name: "Todos" }).waitFor();
  await page.waitForTimeout(100);
  if (await page.evaluate(() => document.activeElement?.tagName === "H1" && document.activeElement.textContent === "Todos")) ok("a new page focuses its heading");
  else fail("focus did not move to the new page's heading");
  if ((await page.title()) === "Todos · Kodo") ok("the tab title names the page");
  else fail(`tab title is "${await page.title()}"`);
  await axe(page, `${label} todos`);
  if (label === "desktop") {
    // New todos take a priority and a project from the form.
    await page.getByLabel("New todo").fill("Send the invoice");
    await page.getByLabel("Priority").selectOption("high");
    await page.getByLabel("Project").selectOption({ label: "Billing platform" });
    await page.getByRole("button", { name: "Add" }).click();
    const added = page.locator(".card", { hasText: "Send the invoice" });
    await added.waitFor();
    const meta = await added.innerText();
    if (/High/i.test(meta) && /Billing platform/i.test(meta)) ok("a new todo shows the priority and project picked");
    else fail(`new todo reads "${meta.replace(/\s+/g, " ")}"`);

    // A todo opens to its description; closing with Escape keeps what was typed.
    await page.getByRole("button", { name: "Send the invoice", exact: true }).click();
    const drawer = page.getByRole("dialog", { name: "Todo: Send the invoice" });
    await drawer.waitFor();
    await axe(page, `${label} todo drawer`);
    await drawer.getByLabel("Description").fill("Use the **new** template.");
    await page.keyboard.press("Escape");
    await added.getByText("Use the new template.").waitFor({ timeout: 5000 }).then(
      () => ok("a todo's description is saved on Escape and shows on its card"),
      () => fail("a todo's description was not saved or shown"),
    );

    // Dragging a todo past the last column must not scroll the board away.
    const board = page.locator(".board");
    const before = await board.evaluate((b) => ({ left: b.scrollLeft, width: b.scrollWidth }));
    const box = await added.boundingBox();
    const view = page.viewportSize();
    await page.mouse.move(box.x + 20, box.y + 10);
    await page.mouse.down();
    for (let x = box.x + 20; x < view.width - 2; x += 40) await page.mouse.move(x, box.y + 10);
    await page.mouse.move(view.width - 2, box.y + 10);
    await page.waitForTimeout(600);
    const during = await board.evaluate((b) => ({ left: b.scrollLeft, width: b.scrollWidth }));
    await page.mouse.up();
    if (during.width === before.width && during.left === before.left) ok("dragging a todo past Done leaves the board where it is");
    else fail(`dragging past Done moved the board: ${JSON.stringify(before)} -> ${JSON.stringify(during)}`);
    // And a drag still moves it.
    await page.locator(".card", { hasText: "Send the invoice" }).waitFor();
    const card2 = await page.locator(".card", { hasText: "Send the invoice" }).boundingBox();
    const doing = await page.getByRole("group", { name: "Doing" }).boundingBox();
    await page.mouse.move(card2.x + 20, card2.y + 10);
    await page.mouse.down();
    for (let i = 1; i <= 10; i++) await page.mouse.move(card2.x + 20 + ((doing.x + 60 - card2.x - 20) * i) / 10, doing.y + 60);
    await page.mouse.up();
    await page.getByRole("group", { name: "Doing" }).getByText("Send the invoice").waitFor({ timeout: 5000 }).then(
      () => ok("dragging a todo onto Doing moves it there"),
      () => fail("dragging a todo onto Doing did not move it"),
    );
  }
  // The desktop app's updater, with the app's side stood in for: a newer version exists.
  const app = await context.newPage();
  await app.setViewportSize(viewport);
  await app.addInitScript(() => {
    const answers = { update_status: "0.0.1", check_update: { version: "9.9.9", notes: "- A newer Kodo.", date: "2027-01-02" } };
    window.__TAURI_INTERNALS__ = { invoke: async (command) => answers[command] };
  });
  await app.goto(url);
  await app.getByText("Kodo 9.9.9 is available.", { exact: true }).waitFor();
  await axe(app, `update notice, ${label}`);
  if (process.env.KODO_SHOTS) await app.screenshot({ path: path.join(process.env.KODO_SHOTS, `update-notice-${label}.png`) });
  await app.getByRole("button", { name: "See the update" }).click();
  await app.getByRole("button", { name: "Install and restart" }).waitFor();
  await axe(app, `Settings with an update, ${label}`);
  if (process.env.KODO_SHOTS) await app.screenshot({ path: path.join(process.env.KODO_SHOTS, `update-settings-${label}.png`) });
  await app.close();

  for (const p of ["Ideas", "Activity", "Settings"]) {
    await nav(page, p);
    await page.getByRole("heading", { name: p, exact: true }).waitFor();
    await axe(page, `${label} ${p.toLowerCase()}`);
  }

  // Export and import say they're working long enough to be seen, then how they went.
  const shot = (name) => process.env.KODO_SHOTS && page.screenshot({ path: path.join(process.env.KODO_SHOTS, `${name}-${label}.png`) });
  const cards = page.getByRole("region", { name: "Notifications" });
  const said = (t) => page.waitForFunction((x) => document.querySelector('[aria-live="polite"]')?.textContent?.includes(x), t, { timeout: 3000 }).then(() => true, () => false);
  await page.getByLabel("Folder to save the export in").fill(path.join(tmp, "nowhere"));
  await page.getByRole("button", { name: "Export", exact: true }).click();
  await cards.getByText("The export wasn't saved").waitFor({ timeout: 5000 }).then(() => ok("a failed export says so in a card"), () => fail("a failed export shows no card"));
  await shot("export-failed");
  // The browser logs that refused request; it is the only error expected here.
  const refused = errors.findIndex((e) => /status of 404/.test(e));
  if (refused >= 0) errors.splice(refused, 1);
  await axe(page, `${label} a failure card`);
  await page.getByLabel("Folder to save the export in").fill(code);
  const exportAt = Date.now();
  await page.getByRole("button", { name: "Export", exact: true }).click();
  await page.getByRole("button", { name: "Exporting…" }).waitFor();
  await shot("exporting");
  await cards.getByText("Export saved").waitFor({ timeout: 5000 }).catch(() => {});
  const held = Date.now() - exportAt;
  if (held >= 500 && (await said("Export saved.")) && !(await cards.getByText("The export wasn't saved").count())) ok(`exporting shows its spinner for ${held} ms, then a card, which is announced`);
  else fail(`export feedback: ${held} ms, cards read "${await cards.innerText().catch(() => "")}"`);
  await shot("export-saved");
  const exported = fs.readdirSync(code).find((f) => f.endsWith(".json"));
  await page.getByLabel("Export file to import").fill(path.join(code, exported));
  await page.getByRole("button", { name: "Check file" }).click();
  await page.getByRole("button", { name: "Import", exact: true }).click();
  await page.getByRole("button", { name: "Importing…" }).waitFor();
  await shot("importing");
  await cards.getByText("Import done").waitFor({ timeout: 5000 }).then(() => ok("an import ends with a card"), () => fail("an import shows no card when it ends"));
  await shot("import-done");
  await axe(page, `${label} a result card`);
  if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)) fail(`${label}: the cards make the page scroll sideways`);
  while (await cards.getByRole("button", { name: "Dismiss" }).count()) await cards.getByRole("button", { name: "Dismiss" }).first().click();
  if (await page.evaluate(() => document.activeElement?.id === "main")) ok("dismissing a card leaves focus on the page");
  else fail("dismissing a card loses focus");
  fs.rmSync(path.join(code, exported));

  // An AI client connects, calls tools and leaves; the page follows without a reload.
  const chip = page.locator(".ai-chip");
  if (/No AI connected/i.test(await chip.innerText())) ok("the top bar says no AI is connected");
  else fail(`with no client the top bar says "${await chip.innerText()}"`);
  const client = new Client({ name: "claude-code", version: "2.1.0" });
  await client.connect(new StdioClientTransport({ command: process.execPath, args: ["--no-warnings=ExperimentalWarning", path.join(root, "packages/mcp/dist/bin.js")], env: { ...process.env, KODO_DATA_DIR: path.join(tmp, "data") }, stderr: "inherit" }));
  await chip.getByText("Claude Code connected").waitFor({ state: "attached", timeout: 5000 }).then(
    () => ok("the top bar names the client when it connects"),
    () => fail("the top bar did not show the connected client"),
  );
  await client.callTool({ name: "list_projects", arguments: {} });
  await client.callTool({ name: "get_ticket", arguments: { ticket: "BILL-99" } });
  await page.waitForTimeout(1000);
  if (await page.locator(".toast").count()) fail("a read by the client claims a record changed");
  else ok("reads by the client raise no toast");
  await chip.click();
  await page.locator(".connection").getByText("BILL-99").first().waitFor({ timeout: 5000 }).catch(() => {});
  const panel = (await page.locator(".connection").innerText()).replace(/\s+/g, " ");
  if (/Connected/i.test(panel) && /Get a ticket BILL-99/.test(panel) && /Failed: not found/i.test(panel) && /List projects/.test(panel)) ok("Activity lists the client's calls and how they ended");
  else fail(`the connection panel reads "${panel}"`);
  await axe(page, `${label} activity with a client connected`);
  await client.close();
  await page.getByText("No AI is connected.").waitFor({ timeout: 5000 }).then(
    () => ok("the client shows as gone after it disconnects"),
    () => fail("the client still shows as connected after it left"),
  );

  await nav(page, "Projects");
  await page.getByRole("button", { name: "Billing platform", exact: true }).click();
  await page.getByRole("group", { name: "Backlog" }).waitFor();
  await axe(page, `${label} board`);
  await page.getByRole("navigation", { name: "Project" }).getByRole("button", { name: /Site health/ }).click();
  await page.getByRole("heading", { name: /Kodo itself/ }).waitFor();
  if (await page.getByText(/Last run failed: The page did not load/).count()) ok("a site that is down says so, with no scores");
  else fail("the down site does not explain its failed run");
  if (await page.getByRole("table", { name: /Failing audits for Kodo itself/ }).count() || (await page.locator(".site").first().locator(".score").count()) === 4) ok("the site shows its four scores");
  else fail("the site's scores are missing");
  await page.getByText(/Run history/).first().click();
  await axe(page, `${label} site health`);
  for (const tab of ["Code", "Security", "Epics", "Repos"]) {
    await page.getByRole("navigation", { name: "Project" }).getByRole("button", { name: new RegExp(tab) }).click();
    await page.waitForTimeout(400);
    await axe(page, `${label} ${tab.toLowerCase()}`);
  }
  await page.getByRole("navigation", { name: "Project" }).getByRole("button", { name: /Board/ }).click();
  await page.getByRole("group", { name: "Backlog" }).waitFor();
  if (label === "desktop") {
    const projects = await api("GET", "/projects");
    if (projects.find((p) => p.name === "Billing platform")?.last_opened_at) ok("opening a project records when it was opened");
    else fail("opening a project did not record it");
  }

  // The drawer: a labelled modal, closed by Escape, focus back on the card.
  const card = page.locator('[data-key="BILL-1"]');
  await card.focus();
  await page.keyboard.press("Enter");
  await page.getByRole("dialog", { name: /BILL-1/ }).waitFor();
  await axe(page, `${label} ticket drawer`);
  await page.keyboard.press("Escape");
  await page.waitForTimeout(100);
  if (await page.evaluate(() => document.activeElement?.getAttribute("data-key") === "BILL-1")) ok("closing the drawer gives focus back to the card");
  else fail("focus did not return to the card after the drawer closed");

  if (label === "desktop") {
    await card.focus();
    await tabRing(page, "board", 6);

    // ACCEPTANCE §7: a card moves between columns from the keyboard, and it is announced.
    await card.focus();
    await page.keyboard.press("Alt+ArrowRight");
    await page.getByRole("group", { name: "Ready" }).locator('[data-key="BILL-1"]').waitFor({ timeout: 5000 }).catch(() => {});
    const inReady = await page.getByRole("group", { name: "Ready" }).locator('[data-key="BILL-1"]').count();
    const said = await page.locator('[aria-live="polite"]').innerText();
    const focused = await page.evaluate(() => document.activeElement?.getAttribute("data-key"));
    if (inReady && /BILL-1 moved to Ready/.test(said) && focused === "BILL-1") ok(`Alt+Right moved the card, kept focus on it, and said "${said.trim()}"`);
    else fail(`keyboard move: in Ready=${inReady}, announced="${said}", focus on ${focused}`);
    await page.keyboard.press("Alt+ArrowLeft");
    await page.getByRole("group", { name: "Backlog" }).locator('[data-key="BILL-1"]').waitFor({ timeout: 5000 });
    // Back in Backlog it is last; Alt+Up takes it to the top.
    await page.keyboard.press("Alt+ArrowUp");
    await page.waitForFunction(() => /position 1 of 2/.test(document.querySelector('[aria-live="polite"]')?.textContent ?? ""), null, { timeout: 5000 }).then(
      () => ok("Alt+Up reorders within the column and says where it went"),
      () => fail("Alt+Up did not reorder within the column"),
    );
    // The announcement comes when the move is saved; the board redraws a moment later.
    await page.waitForFunction(() => document.querySelector('[role="group"][aria-label="Backlog"] [data-key]')?.getAttribute("data-key") === "BILL-1", null, { timeout: 5000 }).catch(() => {});
    const order = await page.getByRole("group", { name: "Backlog" }).locator("[data-key]").evaluateAll((els) => els.map((e) => e.getAttribute("data-key")));
    if (order[0] === "BILL-1") ok("the board shows the new order");
    else fail(`Backlog order is ${order.join(", ")}`);
  }

  if (errors.length) fail(`${label}: page errors: ${errors.join(" | ")}`);
  await page.close();
}

await browser.close();
core.kill();
fs.rmSync(tmp, { recursive: true, force: true });
console.log(failures.length ? `\n${failures.length} failure(s)` : "\nOK");
process.exit(failures.length ? 1 : 0);
