/** Every refusal the core makes has a stable code that the API and MCP pass through. */
export type ErrorCode =
  | "not_found"
  | "invalid"
  | "unknown_field"
  | "path_not_allowed"
  | "repo_in_project"
  | "blocked"
  | "cycle"
  | "confirm_required"
  | "conflict";

export class KodoError extends Error {
  constructor(
    readonly code: ErrorCode,
    message: string,
    readonly details: Record<string, unknown> = {},
  ) {
    super(message);
    this.name = "KodoError";
  }
}

export function notFound(what: string, id: string): KodoError {
  return new KodoError("not_found", `No ${what} with id ${id}.`, { what, id });
}
