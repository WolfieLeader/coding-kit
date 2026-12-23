import { describe, expect, it } from "vitest";
import { createLogger, REDACTED } from "../logger.ts";

describe("logger", () => {
  it("emits valid JSON lines and redacts sensitive keys recursively", () => {
    const lines: { readonly line: string; readonly level: string }[] = [];
    const logger = createLogger({
      service: "checkout",
      now: () => new Date("2026-12-18T12:00:00.000Z"),
      write: (line, level) => {
        lines.push({ line, level });
      },
    });

    logger.info("request handled", {
      userId: "usr_abc",
      password: "super-secret-password",
      headers: {
        authorization: "Bearer example-placeholder",
        cookie: "sid=example",
        "x-api-key": "example-key-value",
      },
      nested: [
        {
          clientSecret: "example-secret",
          refreshToken: "example-token",
          apiKey: "example-api-key",
          safe: "visible",
        },
      ],
    });

    expect(lines).toHaveLength(1);
    expect(JSON.parse(lines[0]!.line)).toMatchObject({
      timestamp: "2026-12-18T12:00:00.000Z",
      level: "info",
      service: "checkout",
      userId: "usr_abc",
      password: REDACTED,
      headers: { authorization: REDACTED, cookie: REDACTED, "x-api-key": REDACTED },
      nested: [{ clientSecret: REDACTED, refreshToken: REDACTED, apiKey: REDACTED, safe: "visible" }],
    });
  });

  it("handles circular references, Error objects, BigInt, and child bindings safely", () => {
    const lines: string[] = [];
    const base = createLogger({
      service: "worker",
      now: () => new Date("2026-12-18T12:00:00.000Z"),
      write: (line) => {
        lines.push(line);
      },
    });
    const child = base.child({ requestId: "req_1", accessToken: "secret-binding" });

    const cyclic: Record<string, unknown> = { count: 99n };
    cyclic["self"] = cyclic;

    child.error("job failed", {
      cyclic,
      err: new Error("upstream timeout"),
    });

    expect(lines).toHaveLength(1);
    expect(JSON.parse(lines[0]!)).toMatchObject({
      requestId: "req_1",
      accessToken: REDACTED,
      cyclic: { count: "99", self: "[Circular]" },
      err: { message: "upstream timeout" },
    });
  });
});
