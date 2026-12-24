import { describe, expect, it } from "vitest";
import { AppError, err, ok } from "../errors.ts";
import { errorResponse, jsonResponse, resultResponse } from "../respond.ts";

describe("respond", () => {
  it("sets JSON content-type, nosniff, and Cache-Control: no-store on sensitive responses", async () => {
    const res = jsonResponse({ session: "active" }, { status: 201, sensitive: true });

    expect(res.status).toBe(201);
    expect(res.headers.get("content-type")).toBe("application/json; charset=utf-8");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toStrictEqual({ session: "active" });
  });

  it("omits Cache-Control: no-store on non-sensitive responses unless caller provides it", () => {
    const res = jsonResponse({ status: "ok" });
    expect(res.headers.get("cache-control")).toBeNull();
  });

  it("maps AppError safely with Cache-Control: no-store and hides internal details", async () => {
    const res = errorResponse(
      new AppError({
        code: "FORBIDDEN",
        message: "Actor lacks billing:write on org_9",
        publicMessage: "Permission denied",
        details: { orgId: "org_9" },
      }),
      { requestId: "req_123" },
    );

    expect(res.status).toBe(403);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.headers.get("x-request-id")).toBe("req_123");
    expect(await res.json()).toStrictEqual({
      error: {
        code: "FORBIDDEN",
        message: "Permission denied",
        requestId: "req_123",
      },
    });
  });

  it("maps unknown errors to a generic 500 without leaking error messages", async () => {
    const res = errorResponse(new Error("ECONNREFUSED postgres://admin:pw@db:5432"));

    expect(res.status).toBe(500);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toStrictEqual({
      error: {
        code: "INTERNAL",
        message: "Internal server error",
      },
    });
  });

  it("answers nothing with 204, and gives no body to a status that takes none", async () => {
    const done = resultResponse(ok(undefined), { sensitive: true });
    expect(done.status).toBe(204);
    expect(done.headers.get("cache-control")).toBe("no-store");
    expect(done.headers.get("content-type")).toBeNull();

    expect(jsonResponse(undefined, { status: 202 }).status).toBe(202);
    for (const status of [204, 205, 304]) {
      const res = jsonResponse({ ignored: true }, { status });
      expect(res.status).toBe(status);
      expect(res.body).toBeNull();
    }

    const empty = jsonResponse(null);
    expect(empty.status).toBe(200);
    expect(await empty.text()).toBe("null");
  });

  it("maps Result<T, AppError> cleanly", async () => {
    const okRes = resultResponse(ok({ id: "ord_1" }), { status: 200 });
    expect(okRes.status).toBe(200);
    expect(await okRes.json()).toStrictEqual({ id: "ord_1" });

    const errRes = resultResponse(
      err(new AppError({ code: "CONFLICT", message: "Duplicate idempotency key" })),
    );
    expect(errRes.status).toBe(409);
    expect(errRes.headers.get("cache-control")).toBe("no-store");
  });
});
