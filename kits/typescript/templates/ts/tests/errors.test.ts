import { describe, expect, it } from "vitest";
import {
  AppError,
  ERROR_HTTP_STATUS,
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
    expect(doubled).toEqual({ ok: true, value: 42 });

    const chained = flatMapResult(doubled, (n) => (n > 0 ? ok(String(n)) : err("non-positive")));
    expect(chained).toEqual({ ok: true, value: "42" });

    const skipped = mapResult(err("boom"), (n: number) => n * 2);
    expect(skipped).toEqual({ ok: false, error: "boom" });
  });
});

describe("AppError", () => {
  it("maps every error code to the expected HTTP status", () => {
    expect(ERROR_HTTP_STATUS.BAD_REQUEST).toBe(400);
    expect(ERROR_HTTP_STATUS.UNAUTHORIZED).toBe(401);
    expect(ERROR_HTTP_STATUS.FORBIDDEN).toBe(403);
    expect(ERROR_HTTP_STATUS.NOT_FOUND).toBe(404);
    expect(ERROR_HTTP_STATUS.CONFLICT).toBe(409);
    expect(ERROR_HTTP_STATUS.RATE_LIMITED).toBe(429);
    expect(ERROR_HTTP_STATUS.INTERNAL).toBe(500);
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
    expect(error.toPublicPayload()).toEqual({
      error: {
        code: "INTERNAL",
        message: "Internal server error",
      },
    });
  });

  it("exposes safe public message for client errors without details", () => {
    const error = new AppError({
      code: "NOT_FOUND",
      message: "Order ord_123 not found for tenant 7",
      publicMessage: "Order not found",
      details: { tenantId: 7 },
    });

    expect(error.status).toBe(404);
    expect(error.toPublicPayload()).toEqual({
      error: {
        code: "NOT_FOUND",
        message: "Order not found",
      },
    });
  });
});
