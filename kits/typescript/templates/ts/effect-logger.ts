import { redactValue } from "./logger.ts";

/** For a logger of your own: what it logs, with every secret property replaced. */
export function redactEffectLogPayload(payload: unknown): unknown {
  return redactValue(payload);
}

/**
 * Takes the secrets of plain objects out of one Effect 4 log.
 *
 * `Logger.consoleJson` hides what `Redacted.make(...)` and `Config.redacted` hold, and prints a property named
 * `password`, `token`, `apiKey`, `authorization` or `cookie` as it is. This hides those too, both in what
 * `Effect.log(...)` gets and in what `Effect.annotateLogs(...)` adds. A secret inside a text stays: log it as a field.
 * So does one in a cause, because Effect makes a text of it: `Effect.log("x", Cause.fail({ password }))` prints it.
 * Use it in place of `Logger.consoleJson` (`testing/effect/logger.test.ts` runs this):
 *
 * ```ts
 * import { Formatter, Logger } from "effect";
 * import { redactEffectLogEntry } from "./effect-logger.ts";
 *
 * export const AppJsonLogger = Logger.formatStructured.pipe(
 *   Logger.map((entry) => Formatter.formatJson(redactEffectLogEntry(entry))),
 *   Logger.withConsoleLog,
 * );
 * // program.pipe(Effect.provide(Logger.layer([AppJsonLogger])))
 * ```
 */
export function redactEffectLogEntry(entry: { readonly message: unknown; readonly annotations: unknown }): unknown {
  return {
    ...entry,
    message: redactEffectLogPayload(entry.message),
    annotations: redactEffectLogPayload(entry.annotations),
  };
}
