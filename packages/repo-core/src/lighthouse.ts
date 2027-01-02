import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { execa } from "execa";

/**
 * Lighthouse, run locally. The CLI drives a Chrome on this machine against a
 * URL the user gave and writes its report to stdout; nothing goes to a cloud
 * service (error reporting is turned off explicitly). Kodo keeps only the
 * summary below, never the whole report, which runs to hundreds of KB.
 */

export const SITE_CATEGORIES = [
  "performance",
  "accessibility",
  "best-practices",
  "seo",
] as const;
export type SiteCategory = (typeof SITE_CATEGORIES)[number];

export type FormFactor = "mobile" | "desktop";

export interface SiteAudit {
  id: string;
  title: string;
  category: SiteCategory;
  /** 0-100; a binary audit that failed is 0 */
  score: number;
  /** How much this audit counts towards its category's score */
  weight: number;
  /** Lighthouse's own short figure, e.g. "2.4 s" */
  displayValue?: string;
}

export interface SiteMetrics {
  fcpMs?: number;
  lcpMs?: number;
  tbtMs?: number;
  cls?: number;
  speedIndexMs?: number;
}

export interface SiteSummary {
  /** 0-100 per category; null where Lighthouse could not score it */
  scores: Record<SiteCategory, number | null>;
  /** Failing audits, the ones that cost the most first */
  audits: SiteAudit[];
  metrics: SiteMetrics;
  finalUrl?: string;
  lighthouseVersion?: string;
  /** Lighthouse ran but could not load or measure the page */
  error?: string;
}

export interface SiteCheckResult extends SiteSummary {
  formFactor: FormFactor;
  durationMs: number;
}

/** The parts of a Lighthouse report (LHR) that the summary reads. */
interface Lhr {
  lighthouseVersion?: string;
  finalDisplayedUrl?: string;
  finalUrl?: string;
  runtimeError?: { code?: string; message?: string };
  categories?: Record<
    string,
    { score?: number | null; auditRefs?: Array<{ id?: string; weight?: number }> }
  >;
  audits?: Record<
    string,
    {
      id?: string;
      title?: string;
      score?: number | null;
      scoreDisplayMode?: string;
      displayValue?: string;
      numericValue?: number;
    }
  >;
}

/** At most this many failing audits are kept per category. */
export const MAX_AUDITS_PER_CATEGORY = 15;

const NOT_SCORED = new Set(["informative", "notApplicable", "manual", "error"]);

function percent(score: number | null | undefined): number | null {
  return typeof score === "number" && Number.isFinite(score)
    ? Math.round(Math.min(1, Math.max(0, score)) * 100)
    : null;
}

function text(value: unknown, max = 200): string | undefined {
  if (typeof value !== "string") return undefined;
  const clean = value.replace(/\s+/g, " ").trim();
  if (!clean) return undefined;
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

/**
 * Turn a Lighthouse report into four scores, the main metrics and the audits
 * that failed. Pure: it reads only the object it is given.
 */
export function summarizeLighthouse(report: unknown): SiteSummary {
  const lhr = (typeof report === "object" && report !== null ? report : {}) as Lhr;
  const categories = lhr.categories ?? {};
  const audits = lhr.audits ?? {};

  const scores = Object.fromEntries(
    SITE_CATEGORIES.map((c) => [c, percent(categories[c]?.score)]),
  ) as Record<SiteCategory, number | null>;

  const failing: SiteAudit[] = [];
  for (const category of SITE_CATEGORIES) {
    const found: SiteAudit[] = [];
    for (const ref of categories[category]?.auditRefs ?? []) {
      const audit = ref.id ? audits[ref.id] : undefined;
      if (!audit || !ref.id) continue;
      if (NOT_SCORED.has(audit.scoreDisplayMode ?? "")) continue;
      const score = percent(audit.score);
      if (score === null || score >= 90) continue;
      // Performance lists every diagnostic with weight 0; only the metrics
      // move its score. Other categories count a weight-0 failure too, since
      // Lighthouse reports those as real problems on the page.
      const weight = typeof ref.weight === "number" ? ref.weight : 0;
      if (category === "performance" && weight === 0 && audit.scoreDisplayMode !== "metricSavings") continue;
      found.push({
        id: ref.id,
        title: text(audit.title) ?? ref.id,
        category,
        score,
        weight,
        ...(text(audit.displayValue, 60) ? { displayValue: text(audit.displayValue, 60) } : {}),
      });
    }
    found.sort((a, b) => b.weight - a.weight || a.score - b.score || a.id.localeCompare(b.id));
    failing.push(...found.slice(0, MAX_AUDITS_PER_CATEGORY));
  }

  const metric = (id: string): number | undefined => {
    const v = audits[id]?.numericValue;
    return typeof v === "number" && Number.isFinite(v) ? v : undefined;
  };
  const metrics: SiteMetrics = {};
  const fcp = metric("first-contentful-paint");
  const lcp = metric("largest-contentful-paint");
  const tbt = metric("total-blocking-time");
  const cls = metric("cumulative-layout-shift");
  const si = metric("speed-index");
  if (fcp !== undefined) metrics.fcpMs = Math.round(fcp);
  if (lcp !== undefined) metrics.lcpMs = Math.round(lcp);
  if (tbt !== undefined) metrics.tbtMs = Math.round(tbt);
  if (cls !== undefined) metrics.cls = Math.round(cls * 1000) / 1000;
  if (si !== undefined) metrics.speedIndexMs = Math.round(si);

  const summary: SiteSummary = { scores, audits: failing, metrics };
  const finalUrl = text(lhr.finalDisplayedUrl ?? lhr.finalUrl, 2048);
  if (finalUrl) summary.finalUrl = finalUrl;
  const version = text(lhr.lighthouseVersion, 40);
  if (version) summary.lighthouseVersion = version;
  if (lhr.runtimeError?.code === "CHROME_INTERSTITIAL_ERROR") {
    summary.error = "The page did not load: nothing answered there, or the certificate was refused. Is the site running?";
  } else if (lhr.runtimeError?.code || lhr.runtimeError?.message) {
    summary.error = text(lhr.runtimeError.message, 300) ?? text(lhr.runtimeError.code) ?? "Lighthouse failed";
  }
  return summary;
}

/**
 * The URL forms Kodo will hand to Lighthouse: http or https, a host, and no
 * user name or password (those would end up stored and shown). Returns the
 * normalised URL or an error to show.
 */
export function checkSiteUrl(input: string): { url: string } | { error: string } {
  let parsed: URL;
  try {
    parsed = new URL(input.trim());
  } catch {
    return { error: "Not a URL. Use one like https://example.com or http://localhost:3000" };
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return { error: "Only http and https URLs can be checked" };
  }
  if (!parsed.hostname) return { error: "The URL needs a host" };
  if (parsed.username || parsed.password) {
    return { error: "Leave the user name and password out of the URL" };
  }
  parsed.hash = "";
  return { url: parsed.toString() };
}

export interface LighthouseOptions {
  formFactor?: FormFactor;
  /** Chrome to drive. Without it Lighthouse looks for CHROME_PATH, then the usual places. */
  chromePath?: string;
  timeoutMs?: number;
  signal?: AbortSignal;
  /** Override how the CLI is found (tests). */
  cli?: { command: string; args: string[] };
}

const DEFAULT_TIMEOUT_MS = 180_000;
const MAX_REPORT_BYTES = 64 * 1024 * 1024;

/** The Lighthouse CLI: the installed package if there is one, else `lighthouse` on PATH. */
export function lighthouseCli(): { command: string; args: string[] } {
  try {
    const require = createRequire(import.meta.url);
    return { command: process.execPath, args: [require.resolve("lighthouse/cli/index.js")] };
  } catch {
    return { command: "lighthouse", args: [] };
  }
}

/** @internal exported for tests */
export function lighthouseArgs(url: string, formFactor: FormFactor, runningAsRoot: boolean): string[] {
  const chromeFlags = ["--headless=new"];
  // Chrome refuses to start sandboxed as root (containers, CI).
  if (runningAsRoot) chromeFlags.push("--no-sandbox");
  const args = [
    url,
    "--output=json",
    "--output-path=stdout",
    "--quiet",
    "--no-enable-error-reporting",
    `--only-categories=${SITE_CATEGORIES.join(",")}`,
    `--chrome-flags=${chromeFlags.join(" ")}`,
  ];
  if (formFactor === "desktop") args.push("--preset=desktop");
  return args;
}

function failure(formFactor: FormFactor, started: number, error: string): SiteCheckResult {
  return {
    scores: { performance: null, accessibility: null, "best-practices": null, seo: null },
    audits: [],
    metrics: {},
    error,
    formFactor,
    durationMs: Date.now() - started,
  };
}

/**
 * On Windows a command that doesn't exist still "runs": it goes through
 * cmd.exe, which exits 1 with a message in the system's language, so there is
 * no ENOENT to read. Look for it on PATH instead. Always false elsewhere.
 */
export function notOnWindowsPath(command: string, platform: NodeJS.Platform = process.platform, env: NodeJS.ProcessEnv = process.env): boolean {
  if (platform !== "win32" || /[\\/]/.test(command)) return false;
  const names = ["", ...(env.PATHEXT || ".COM;.EXE;.BAT;.CMD").split(";")].map((ext) => command + ext);
  const dirs = (env.PATH ?? env.Path ?? "").split(";").filter(Boolean);
  return !dirs.some((dir) => names.some((name) => fs.existsSync(path.join(dir, name))));
}

/** Explain a failed run in words a person can act on. */
export function explainLighthouseFailure(stderr: string, missingCli: boolean): string {
  if (missingCli) {
    return "Lighthouse is not installed. Run `npm install -g lighthouse`, or start Kodo from its folder with `pnpm start`.";
  }
  if (/No Chrome installations found|CHROME_PATH/i.test(stderr)) {
    return "No Chrome found. Install Google Chrome or set CHROME_PATH to a Chrome or Chromium binary.";
  }
  if (/ECONNREFUSED|ERR_CONNECTION_REFUSED|interstitial/i.test(stderr)) {
    return "The page did not load: nothing answered there, or the certificate was refused. Is the site running?";
  }
  if (/ERR_NAME_NOT_RESOLVED|ENOTFOUND/i.test(stderr)) {
    return "The host name did not resolve.";
  }
  const line = stderr
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .find((l) => /error/i.test(l));
  return text(line?.replace(/^Runtime error encountered:\s*/i, ""), 300) ?? "Lighthouse stopped without a report.";
}

/**
 * Run Lighthouse against one URL. Never throws: a failure comes back as a
 * result with `error` set and no scores, so a check that could not run is
 * never mistaken for a site that scored zero.
 */
export async function runLighthouse(
  rawUrl: string,
  options: LighthouseOptions = {},
): Promise<SiteCheckResult> {
  const formFactor = options.formFactor ?? "mobile";
  const started = Date.now();
  const checked = checkSiteUrl(rawUrl);
  if ("error" in checked) return failure(formFactor, started, checked.error);

  const cli = options.cli ?? lighthouseCli();
  const env: Record<string, string> = {};
  if (options.chromePath) env.CHROME_PATH = options.chromePath;
  const root = typeof process.getuid === "function" && process.getuid() === 0;

  let result;
  try {
    result = await execa(cli.command, [...cli.args, ...lighthouseArgs(checked.url, formFactor, root)], {
      reject: false,
      timeout: options.timeoutMs ?? DEFAULT_TIMEOUT_MS,
      maxBuffer: MAX_REPORT_BYTES,
      cancelSignal: options.signal,
      env,
      stdin: "ignore",
    });
  } catch (error) {
    const missing = (error as NodeJS.ErrnoException)?.code === "ENOENT";
    return failure(formFactor, started, explainLighthouseFailure(String(error), missing));
  }

  if (result.isCanceled) return failure(formFactor, started, "Cancelled");
  if (result.timedOut) return failure(formFactor, started, "Lighthouse took too long and was stopped");
  const missing = (result as { code?: string }).code === "ENOENT" || notOnWindowsPath(cli.command);

  let report: unknown;
  try {
    report = JSON.parse(String(result.stdout ?? ""));
  } catch {
    return failure(formFactor, started, explainLighthouseFailure(String(result.stderr ?? ""), missing));
  }
  const summary = summarizeLighthouse(report);
  if (Object.values(summary.scores).every((s) => s === null) && !summary.error) {
    summary.error = "Lighthouse returned no scores";
  }
  return { ...summary, formFactor, durationMs: Date.now() - started };
}
