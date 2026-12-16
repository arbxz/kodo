import { KodoError } from "@kodo/core";
import type { Field, ToolDef } from "./catalog.js";

export type Args = Record<string, unknown>;

/**
 * Check a call's arguments against its catalog schema. Arguments come from a
 * model reading untrusted text, so anything not in the schema is refused
 * (unknown_field) rather than ignored, and every value is type and length
 * checked before the core sees it.
 */
export function checkArgs(def: ToolDef, raw: unknown): Args {
  if (raw === undefined || raw === null) raw = {};
  if (typeof raw !== "object" || Array.isArray(raw)) throw new KodoError("invalid", "Arguments must be an object.");
  const args = raw as Args;
  const props = def.inputSchema.properties;
  for (const key of Object.keys(args)) {
    if (!Object.hasOwn(props, key)) {
      throw new KodoError("unknown_field", `${def.name} has no argument called ${key}. It takes: ${Object.keys(props).join(", ") || "nothing"}.`, { field: key });
    }
  }
  for (const key of def.inputSchema.required ?? []) {
    if (args[key] === undefined || args[key] === null) throw new KodoError("invalid", `${def.name} needs ${key}.`, { field: key });
  }
  for (const [key, value] of Object.entries(args)) {
    if (value === undefined) continue;
    checkValue(key, props[key], value);
  }
  return args;
}

function checkValue(key: string, f: Field, value: unknown): void {
  if (value === null) {
    if (f.nullable) return;
    throw new KodoError("invalid", `${key} can't be null.`, { field: key });
  }
  const bad = (what: string) => new KodoError("invalid", `${key} ${what}.`, { field: key });
  switch (f.type) {
    case "string":
      if (typeof value !== "string") throw bad("should be text");
      if (f.maxLength !== undefined && value.length > f.maxLength) throw bad(`is longer than ${f.maxLength} characters`);
      if (f.enum && !f.enum.includes(value)) throw bad(`should be one of ${f.enum.join(", ")}`);
      return;
    case "integer":
      if (typeof value !== "number" || !Number.isInteger(value)) throw bad("should be a whole number");
      if (f.minimum !== undefined && value < f.minimum) throw bad(`should be at least ${f.minimum}`);
      if (f.maximum !== undefined && value > f.maximum) throw bad(`should be at most ${f.maximum}`);
      return;
    case "boolean":
      if (typeof value !== "boolean") throw bad("should be true or false");
      return;
    case "array":
      if (!Array.isArray(value)) throw bad("should be a list");
      if (f.maxItems !== undefined && value.length > f.maxItems) throw bad(`has more than ${f.maxItems} items`);
      for (const item of value) {
        if (typeof item !== "string") throw bad("should be a list of text");
        if (f.items?.maxLength !== undefined && item.length > f.items.maxLength) throw bad(`has an item longer than ${f.items.maxLength} characters`);
      }
      return;
  }
}

export const str = (a: Args, k: string): string | undefined => a[k] as string | undefined;
export const req = (a: Args, k: string): string => a[k] as string;
