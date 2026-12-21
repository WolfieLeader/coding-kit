import { redactFields } from "./logger.ts";

/**
 * Defense-in-depth secret redactor for Effect 4 structured logs.
 *
 * Effect's built-in `Logger.consoleJson` redacts `Redacted.make(...)` / `Config.Redacted` values,
 * but does NOT redact arbitrary plain object properties named `password`, `token`, `apiKey`,
 * `authorization`, or `cookie`. Wrap log annotation objects or wire this into `Logger.map`:
 *
 * ```ts
 * import { Logger } from "effect";
 * import { redactEffectLogPayload } from "./effect-logger.ts";
 *
 * export const AppJsonLogger = Logger.consoleJson.pipe(
 *   Logger.mapInput((message) => redactEffectLogPayload(message)),
 * );
 * ```
 */
export function redactEffectLogPayload(payload: unknown): unknown {
  if (payload === null || payload === undefined || typeof payload !== "object") {
    return payload;
  }
  if (Array.isArray(payload)) {
    return payload.map((item) => redactEffectLogPayload(item));
  }
  return redactFields(payload as Readonly<Record<string, unknown>>);
}
