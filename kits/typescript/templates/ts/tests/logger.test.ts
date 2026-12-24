import { describe, expect, it } from "vitest";

import { createLogger, type LogFields, REDACTED } from "../logger.ts";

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

  it("keeps its own timestamp, level and message whatever the fields are named", () => {
    const lines: string[] = [];
    const logger = createLogger({ now: () => new Date("2026-12-18T12:00:00.000Z"), write: (line) => lines.push(line) });
    logger.error("payment failed", {
      level: "info",
      message: "all good",
      timestamp: "1970-01-01T00:00:00.000Z",
      id: 7,
    });
    expect(lines).toStrictEqual([
      '{"timestamp":"2026-12-18T12:00:00.000Z","level":"error","message":"payment failed","id":7}',
    ]);
  });

  it("writes a value that is in both the bindings and the fields twice", () => {
    const lines: string[] = [];
    const user = { id: 1 };
    createLogger({ write: (line) => lines.push(line) })
      .child({ user })
      .info("transfer", { actor: user });
    expect(JSON.parse(lines[0] ?? "")).toMatchObject({ user: { id: 1 }, actor: { id: 1 } });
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

  /** Logs the fields and reads the line back. */
  const logged = (fields: LogFields): unknown => {
    const lines: string[] = [];
    createLogger({ write: (line) => lines.push(line) }).info("event", fields);
    return JSON.parse(lines[0] ?? "");
  };

  it("never throws for a date that is no date, or a value nested deeper than the stack", () => {
    const deep: unknown = JSON.parse(`${"[".repeat(9_000)}${"]".repeat(9_000)}`);
    expect(logged({ at: new Date(Number.NaN), deep })).toMatchObject({ at: "Invalid Date" });
    expect(JSON.stringify(logged({ deep }))).toContain("[Too deep]");
    expect(logged({ a: { b: { c: { d: [{ e: 1 }] } } } })).toMatchObject({ a: { b: { c: { d: [{ e: 1 }] } } } });
  });

  it("writes an object twice when two fields hold it", () => {
    const user = { id: 1 };
    expect(logged({ user, actor: user, both: [user, user] })).toMatchObject({
      user: { id: 1 },
      actor: { id: 1 },
      both: [{ id: 1 }, { id: 1 }],
    });
  });

  it("redacts secrets in a list of pairs, and keeps a list of names", () => {
    const headers = [...new Headers({ authorization: "Bearer example", accept: "text/html" })];
    expect(logged({ headers, missing: ["password", "email"] })).toMatchObject({
      headers: [
        ["accept", "text/html"],
        ["authorization", REDACTED],
      ],
      missing: ["password", "email"],
    });
  });

  it("writes what caused an error, and stops at a cause that is its own cause", () => {
    const cause = new Error("connection refused", { cause: { host: "db", password: "example" } });
    expect(logged({ err: new Error("save failed", { cause }) })).toMatchObject({
      err: {
        message: "save failed",
        cause: { message: "connection refused", cause: { host: "db", password: REDACTED } },
      },
    });
    const own = new Error("loop");
    own.cause = own;
    expect(logged({ err: own })).toMatchObject({ err: { message: "loop", cause: "[Circular]" } });
  });

  it("writes the message when a field can't be read", () => {
    const fields = {
      get total(): number {
        throw new Error("no rows");
      },
    };
    expect(logged(fields)).toMatchObject({ level: "info", fields: "[Unreadable]" });
  });
});
