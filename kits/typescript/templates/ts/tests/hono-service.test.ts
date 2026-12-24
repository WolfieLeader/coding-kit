import { describe, expect, it } from "vitest";
import { applySecurityHeaders, createErrorHandler } from "../../setups/hono-service.ts";
import { createLogger } from "../logger.ts";

/** The shape of Hono's `HTTPException`. */
class HTTPException extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
  getResponse(): Response {
    return new Response(this.message, { status: this.status, headers: { "www-authenticate": "Bearer" } });
  }
}

describe("createErrorHandler", () => {
  const lines: string[] = [];
  const onError = createErrorHandler(createLogger({ write: (line) => lines.push(line) }));

  it("answers what Hono's middleware refused with its own status and no message", async () => {
    const response = onError(new HTTPException(401, "no key 7 in 10.0.0.12"), "req_1");
    expect(response.status).toBe(401);
    expect(response.headers.get("www-authenticate")).toBe("Bearer");
    expect(await response.json()).toMatchObject({ error: { code: "UNAUTHORIZED", requestId: "req_1" } });
    expect(JSON.parse(lines.pop() ?? "")).toMatchObject({ level: "info", status: 401, reason: "no key 7 in 10.0.0.12" });
  });

  it("keeps a status that has no code of ours", async () => {
    const response = onError(new HTTPException(418, "teapot"));
    expect(response.status).toBe(418);
    expect(await response.text()).not.toContain("teapot");
    lines.pop();
  });

  it.each([new HTTPException(500, "connect to 10.0.0.12 failed"), new Error("connect to 10.0.0.12 failed")])(
    "logs a failure and hides its message",
    async (error) => {
      const response = onError(error, "req_1");
      expect(response.status).toBe(500);
      expect(await response.text()).not.toContain("10.0.0.12");
      expect(lines.pop()).toContain("unhandled_request_error");
    },
  );
});

describe("applySecurityHeaders", () => {
  it("keeps a page's own policies and sets the defaults when there are none", () => {
    const policies = {
      "content-security-policy": "default-src 'self'",
      "strict-transport-security": "max-age=63072000; includeSubDomains; preload",
    };
    const own = applySecurityHeaders(new Response("", { headers: policies }));
    expect(Object.fromEntries(own.headers)).toMatchObject(policies);
    const bare = applySecurityHeaders(new Response(""));
    expect(bare.headers.get("content-security-policy")).toBe("frame-ancestors 'none'");
    expect(bare.headers.get("strict-transport-security")).toBe("max-age=31536000");
  });
});
