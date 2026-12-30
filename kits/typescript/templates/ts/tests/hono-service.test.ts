import { getEventListeners } from "node:events";
import process from "node:process";

import { describe, expect, it } from "vitest";

import {
  applySecurityHeaders,
  createErrorHandler,
  handleReadiness,
  runEffectHandler,
} from "../../setups/hono-service.ts";
import { createLogger } from "../logger.ts";

/** The shape of Hono's `HTTPException`. */
class HTTPException extends Error {
  readonly status: number;
  readonly #answer: Response | undefined;
  constructor(status: number, message: string, answer?: Response) {
    super(message);
    this.status = status;
    this.#answer = answer;
  }
  getResponse(): Response {
    return (
      this.#answer ?? new Response(this.message, { status: this.status, headers: { "www-authenticate": "Bearer" } })
    );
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
    expect(JSON.parse(lines.pop() ?? "")).toMatchObject({
      level: "info",
      status: 401,
      reason: "no key 7 in 10.0.0.12",
    });
  });

  it("keeps a status that has no code of ours", async () => {
    const response = onError(new HTTPException(418, "teapot"));
    expect(response.status).toBe(418);
    expect(await response.text()).not.toContain("teapot");
    lines.pop();
  });

  it.each([
    [302, { location: "/sign-in" }],
    [304, { etag: '"v1"' }],
    [204, {}],
  ])("sends an answer of %i that middleware threw as it is", async (status, headers) => {
    const response = onError(new HTTPException(status, "", new Response(null, { status, headers })));
    expect(response.status).toBe(status);
    expect(Object.fromEntries(response.headers)).toStrictEqual(headers);
    expect(await response.text()).toBe("");
    expect(lines).toStrictEqual([]);
  });

  it.each([
    { status: null, getResponse: undefined },
    { status: 404, getResponse: undefined },
    { status: "404", getResponse: () => new Response("10.0.0.12") },
    { status: 0, getResponse: () => new Response("10.0.0.12") },
  ])("answers 500 to an error that only looks like Hono's: %j", async (fields) => {
    const response = onError(Object.assign(new Error("connect to 10.0.0.12 failed"), fields));
    expect(response.status).toBe(500);
    expect(await response.text()).not.toContain("10.0.0.12");
    expect(lines.pop()).toContain("unhandled_request_error");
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

describe("handleReadiness", () => {
  const logger = createLogger({ write: () => undefined });

  it("answers 503 at the limit when a check never ends and ignores the signal", async () => {
    const hangs = () => new Promise<void>(() => {});
    expect((await handleReadiness({ logger, checkDatabase: hangs }, 20)).status).toBe(503);
    expect((await handleReadiness({ logger, checkDatabase: async () => {}, checkCache: hangs }, 20)).status).toBe(503);
  });

  it("answers 200 when the checks pass and 503 when one fails", async () => {
    const passes = async (): Promise<void> => {};
    expect((await handleReadiness({ logger, checkDatabase: passes, checkCache: passes })).status).toBe(200);
    const fails = async (): Promise<void> => {
      throw new Error("connection refused");
    };
    expect((await handleReadiness({ logger, checkDatabase: fails })).status).toBe(503);
  });

  it("answers 503, and leaves no failure behind, when one check rejects and the other throws at once", async () => {
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown): number => unhandled.push(reason);
    process.on("unhandledRejection", onUnhandled);
    try {
      const rejects = async (): Promise<void> => {
        throw new Error("connection refused");
      };
      const throws = (): Promise<void> => {
        throw new TypeError("cache is undefined");
      };
      const checks = [
        { checkDatabase: rejects, checkCache: throws },
        { checkDatabase: throws, checkCache: rejects },
        { checkDatabase: rejects, checkCache: rejects },
      ];
      for (const check of checks) expect((await handleReadiness({ logger, ...check })).status).toBe(503);
      // Node reports one after the promises of this turn.
      await new Promise((resolve) => {
        setImmediate(resolve);
      });
      expect(unhandled).toStrictEqual([]);
    } finally {
      process.off("unhandledRejection", onUnhandled);
    }
  });

  it("runs the checks at the same time, and stops listening after them", async () => {
    const both = Promise.withResolvers<void>();
    const signals: AbortSignal[] = [];
    // Each check ends only when the other has started.
    const check = async (signal: AbortSignal): Promise<void> => {
      if (signals.push(signal) === 2) both.resolve();
      await both.promise;
    };
    expect((await handleReadiness({ logger, checkDatabase: check, checkCache: check }, 500)).status).toBe(200);
    expect(signals.flatMap((signal) => getEventListeners(signal, "abort"))).toStrictEqual([]);
  });
});

describe("runEffectHandler", () => {
  it("answers 204 when the work returns nothing", async () => {
    const response = await runEffectHandler(async () => undefined, createLogger({ write: () => undefined }));
    expect(response.status).toBe(204);
    expect(response.headers.get("cache-control")).toBe("no-store");
  });
});
