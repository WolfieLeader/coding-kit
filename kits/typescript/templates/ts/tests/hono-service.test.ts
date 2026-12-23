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

  it("answers what Hono's middleware refused with its own status", async () => {
    const response = onError(new HTTPException(401, "Unauthorized"));
    expect(response.status).toBe(401);
    expect(response.headers.get("www-authenticate")).toBe("Bearer");
    expect(await response.text()).toBe("Unauthorized");
    expect(lines).toStrictEqual([]);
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
  it("keeps a page's own policy and sets one that forbids frames when there is none", () => {
    const policy = "default-src 'self'";
    const own = applySecurityHeaders(new Response("", { headers: { "content-security-policy": policy } }));
    expect(own.headers.get("content-security-policy")).toBe(policy);
    const bare = applySecurityHeaders(new Response(""));
    expect(bare.headers.get("content-security-policy")).toBe("frame-ancestors 'none'");
    expect(bare.headers.get("strict-transport-security")).toBe("max-age=31536000");
  });
});
