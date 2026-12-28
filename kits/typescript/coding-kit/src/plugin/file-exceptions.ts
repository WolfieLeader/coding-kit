import { normalizeMeaningfulReason } from "../oxlint/reason.ts";
import { configRelativePaths, matchesAllowPath, type RuleContext } from "./ast.ts";

/** One thing that one file may hold, and why: `{ file: "src/map.tsx", key: "height", reason: "…" }`. */
export type FileException<Key extends string> = Readonly<Record<Key | "file" | "reason", string>>;

/** The schema of an `allow` option whose entries name the exception by `key`. */
export function fileExceptionsSchema(key: string): Record<string, unknown> {
  const text = { type: "string", minLength: 1 };
  return {
    type: "array",
    items: {
      type: "object",
      properties: { file: text, [key]: text, reason: text },
      required: ["file", key, "reason"],
      additionalProperties: false,
    },
  };
}

/** What the linted file may hold. An entry with filler for a reason, or none, allows nothing. */
export function allowedInFile<Key extends string>(
  context: RuleContext,
  allow: readonly FileException<Key>[] | undefined,
  key: Key,
): ReadonlySet<string> {
  if (allow === undefined || allow.length === 0) return new Set();
  const paths = configRelativePaths(context);
  const allowed = new Set<string>();
  for (const entry of allow) {
    if (
      normalizeMeaningfulReason(entry.reason) !== undefined &&
      paths.some((relPath) => matchesAllowPath(relPath, [entry.file]))
    ) {
      allowed.add(entry[key]);
    }
  }
  return allowed;
}
