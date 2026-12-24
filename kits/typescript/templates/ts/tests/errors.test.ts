import { describe, expect, it } from "vitest";
import {
  AppError,
  err,
  flatMapResult,
  isAppError,
  isErr,
  isOk,
  mapResult,
  ok,
} from "../errors.ts";

describe("Result helpers", () => {
  it("constructs and narrows Ok and Err values", () => {
    const success = ok(21);
    const failure = err("invalid");

    expect(isOk(success)).toBe(true);
    expect(isErr(success)).toBe(false);
    expect(isOk(failure)).toBe(false);
    expect(isErr(failure)).toBe(true);
  });

  it("maps and chains Ok values while preserving Err untouched", () => {
    const doubled = mapResult(ok(21), (n) => n * 2);
    expect(doubled).toStrictEqual({ ok: true, value: 42 });

    const chained = flatMapResult(doubled, (n) => (n > 0 ? ok(String(n)) : err("non-positive")));
    expect(chained).toStrictEqual({ ok: true, value: "42" });

    const skipped = mapResult(err("boom"), (n: number) => n * 2);
    expect(skipped).toStrictEqual({ ok: false, error: "boom" });
  });
});

describe("AppError", () => {
  it.each([
    ["BAD_REQUEST", 400],
    ["UNAUTHORIZED", 401],
    ["FORBIDDEN", 403],
    ["NOT_FOUND", 404],
    ["CONFLICT", 409],
    ["RATE_LIMITED", 429],
    ["INTERNAL", 500],
  ] as const)("answers %s with %i", (code, status) => {
    expect(new AppError({ code, message: "x" }).status).toBe(status);
  });

  it("never leaks internal messages or details on INTERNAL errors", () => {
    const error = new AppError({
      code: "INTERNAL",
      message: "SELECT * FROM credentials failed: connection refused",
      details: { host: "10.0.0.12", table: "credentials" },
    });

    expect(isAppError(error)).toBe(true);
    expect(error.status).toBe(500);
    expect(error.publicMessage).toBe("Internal server error");
    expect(error.toPublicPayload()).toStrictEqual({
      error: {
        code: "INTERNAL",
        message: "Internal server error",
      },
    });
  });

  it("keeps the internal message internal when a client error has no public one", () => {
    const error = new AppError({ code: "NOT_FOUND", message: "Order ord_123 not found for tenant 7" });
    expect(error.toPublicPayload().error.message).toBe("Resource not found");
  });

  it("exposes safe public message for client errors without details", () => {
    const error = new AppError({
      code: "NOT_FOUND",
      message: "Order ord_123 not found for tenant 7",
      publicMessage: "Order not found",
      details: { tenantId: 7 },
    });

    expect(error.status).toBe(404);
    expect(error.toPublicPayload()).toStrictEqual({
      error: {
        code: "NOT_FOUND",
        message: "Order not found",
      },
    });
  });
});
