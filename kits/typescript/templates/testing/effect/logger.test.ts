import { Effect, Formatter, Logger } from "effect";
import { expect, it, vi } from "vitest";

import { redactEffectLogEntry } from "../../ts/effect-logger.ts";

/** The logger that the comment in `ts/effect-logger.ts` shows. */
const AppJsonLogger = Logger.formatStructured.pipe(
  Logger.map((entry) => Formatter.formatJson(redactEffectLogEntry(entry))),
  Logger.withConsoleLog,
);

it("writes a line of JSON with no secret in the message or in the annotations", () => {
  const write = vi.spyOn(console, "log").mockImplementation(() => undefined);
  try {
    const program = Effect.log("signed in", { user: "u_1", password: "hunter2-message" }).pipe(
      Effect.annotateLogs({ requestId: "req_1", apiKey: "hunter2-annotation", request: { cookie: "hunter2-nested" } }),
    );
    Effect.runSync(program.pipe(Effect.provide(Logger.layer([AppJsonLogger]))));

    expect(write).toHaveBeenCalledOnce();
    const line = String(write.mock.calls[0]?.[0]);
    expect(line).not.toContain("hunter2");
    expect(JSON.parse(line)).toMatchObject({
      level: "INFO",
      message: ["signed in", { user: "u_1", password: "[REDACTED]" }],
      annotations: { requestId: "req_1", apiKey: "[REDACTED]", request: { cookie: "[REDACTED]" } },
    });
  } finally {
    write.mockRestore();
  }
});
