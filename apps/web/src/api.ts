/**
 * The core's loopback API. The core serves this UI and puts a per-launch
 * token in a meta tag; in `pnpm dev` Vite proxies /api and passes the token
 * through VITE_KODO_TOKEN instead.
 */
const token =
  document.querySelector<HTMLMetaElement>('meta[name="kodo-token"]')?.content ?? (import.meta.env.VITE_KODO_TOKEN as string | undefined) ?? "";

export class ApiError extends Error {
  constructor(readonly code: string, message: string, readonly details: Record<string, unknown> = {}) {
    super(message);
  }
}

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(`/api${path}`, {
    method,
    headers: { authorization: `Bearer ${token}`, ...(body === undefined ? {} : { "content-type": "application/json" }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string; message?: string; details?: Record<string, unknown> };
  if (!res.ok) throw new ApiError(data.error ?? "error", data.message ?? `Request failed (${res.status}).`, data.details);
  return data;
}

export const api = {
  get: <T>(p: string) => call<T>("GET", p),
  post: <T>(p: string, b: unknown = {}) => call<T>("POST", p, b),
  patch: <T>(p: string, b: unknown) => call<T>("PATCH", p, b),
  put: <T>(p: string, b: unknown) => call<T>("PUT", p, b),
  del: <T>(p: string, b?: unknown) => call<T>("DELETE", p, b),
};

export interface ChangeEvent { entity: string; id: string; source: "ui" | "claude" }

/** Live changes, including Claude's through MCP. Reconnects on its own. */
export function subscribe(onChange: (e: ChangeEvent) => void): () => void {
  const es = new EventSource(`/api/events?token=${encodeURIComponent(token)}`);
  es.addEventListener("change", (m) => onChange(JSON.parse((m as MessageEvent).data) as ChangeEvent));
  return () => es.close();
}

// ---------- shapes the core returns ----------

export type Priority = "low" | "med" | "high";
export interface Project {
  id: string; name: string; slug: string; prefix: string; created_at: string; archived_at: string | null;
  needs_you: boolean; advisories: { critical: number; high: number }; tickets: string[];
  health?: SiteHealth;
  favorite: number; last_opened_at: string | null;
  /** The last check of its repos (daily, or Run checks); null until each repo has one. */
  check?: ProjectCheck | null;
  /** Pinned projects only: the three most pressing open tickets. */
  top?: TopTicket[];
}
export interface Repo { id: string; path: string; name: string; remote: string | null; projects?: { id: string; name: string }[] }
export interface Epic { id: string; title: string; summary: string; status: string }
export interface Ticket {
  id: string; key: string; number: number; title: string; body: string; column_id: string; epic_id: string | null;
  priority: Priority; repo_id: string | null; branch: string | null; package: string | null; needs_you: number;
  blocked_by: string[]; blocks: string[]; relates: string[]; is_blocked?: boolean; created_at: string; closed_at: string | null;
}
export interface Column { id: string; name: string; position: string; wip_limit: number | null }
export interface Board { project: Project; epics: Epic[]; columns: (Column & { tickets: Ticket[] })[] }
export interface GitStatus {
  branch: string | null; detached: boolean; upstream: string | null; ahead: number; behind: number; changed: number;
  untracked: number; stashes: number; lastTag: string | null; lastCommit: { sha: string; subject: string; date: string } | null;
  repo: string | null; fetchedAt: string | null; error?: string;
}
export interface CiRun { workflow: string; status: string; conclusion: string | null; url: string; createdAt: string }
export interface RepoStatus { repo: Repo; git: GitStatus | null; ci: CiRun | null | "unknown"; commits: { sha: string; subject: string; date: string }[] }
export interface Advisory { repo_id: string; package: string; severity: string; title: string; url: string | null; fix: string | null; first_seen: string; is_new: boolean }
export interface SecurityRow { repo: Repo; audit: { at: string; error: string | null } | null; advisories: Advisory[] }
export interface Todo { id: string; title: string; notes: string; column_id: string; due: string | null; project_id: string | null; priority: Priority }
export interface RepoCheck { at: string; behind: number; ahead: number; changed: number; ciFailing: boolean; errors: number }
export type ProjectCheck = RepoCheck;
export interface TopTicket { id: string; key: string; title: string; priority: Priority; column: string; needs_you: boolean }
export interface Idea { id: string; text: string; tags: string[]; project_id: string | null; created_at: string }
export interface Activity { id: number; at: string; source: "ui" | "claude"; entity: string; entity_id: string; before: unknown; after: unknown; undone_at: string | null }
export interface McpSession { id: string; client: string; version: string | null; started_at: string; calls: number; last_call_at: string | null }
export interface McpCall {
  id: number; client: string; tool: string; title: string; target: string | null; at: string; duration_ms: number | null;
  state: "running" | "done" | "failed" | "interrupted"; error: string | null;
}
/** Which AI clients are connected over MCP, and their latest calls, newest first. */
export interface McpStatus { sessions: McpSession[]; last: { client: string; seen_at: string } | null; calls: McpCall[] }
export interface Found { path: string; name: string; members: string[]; inProjects: string[] }

export type SiteCategory = "performance" | "accessibility" | "best-practices" | "seo";
export type SiteScores = Record<SiteCategory, number | null>;
export interface SiteAudit { id: string; title: string; category: SiteCategory; score: number; weight: number; displayValue?: string }
export interface SiteMetrics { fcpMs?: number; lcpMs?: number; tbtMs?: number; cls?: number; speedIndexMs?: number }
export interface SiteRun { id: number; at: string; form_factor: "mobile" | "desktop"; scores: SiteScores; metrics: SiteMetrics; audits: SiteAudit[]; error: string | null; duration_ms: number | null }
export interface Site {
  id: string; project_id: string; url: string; label: string; form_factor: "mobile" | "desktop"; created_at: string;
  latest: SiteRun | null; previous: SiteRun | null; drops: SiteCategory[]; running: boolean;
}
export interface SiteHealth { sites: number; scored: number; scores: SiteScores | null; checked_at: string | null; failed: number; drops: number }
