import { Readable } from "node:stream";

import { describe, expect, it, vi } from "vitest";

import {
  createHttpClient,
  isReplayableBody,
  parseRetryAfterMs,
  redactHeaders,
  type RedirectMode,
} from "../http-client.ts";

describe("createHttpClient", () => {
  it("retries GET on 503 with a stable x-client-request-id across attempts", async () => {
    const seenIds: string[] = [];
    const seenRedirects: (RedirectMode | undefined)[] = [];
    const delays: number[] = [];
    let call = 0;

    const client = createHttpClient({
      maxAttempts: 3,
      baseDelayMs: 100,
      random: () => 0.5,
      sleep: async (ms) => {
        delays.push(ms);
      },
      fetchImpl: async (_url, init) => {
        call += 1;
        seenIds.push(new Headers(init?.headers).get("x-client-request-id") ?? "");
        seenRedirects.push(init?.redirect);
        if (call < 3) {
          return new Response("upstream busy", { status: 503 });
        }
        return Response.json({ ok: true });
      },
    });

    const result = await client.request("https://api.example.test/items");
    expect(result.attempts).toBe(3);
    expect(result.response.status).toBe(200);
    expect(seenIds).toHaveLength(3);
    expect(new Set(seenIds).size).toBe(1);
    expect(seenIds[0]).toBe(result.requestId);
    expect(seenRedirects).toStrictEqual(["manual", "manual", "manual"]);
    expect(delays).toStrictEqual([50, 100]);
  });

  it("makes the request ID with the `crypto` that browsers and Workers have too", async () => {
    const id = "00000000-0000-4000-8000-000000000001";
    const randomUUID = vi.spyOn(globalThis.crypto, "randomUUID").mockReturnValue(id);
    try {
      const client = createHttpClient({ fetchImpl: async () => new Response("") });
      expect((await client.request("https://api.example.test/items")).requestId).toBe(id);
    } finally {
      randomUUID.mockRestore();
    }
  });

  it("never auto-retries POST on 500 or network error, but honors explicit 429 Retry-After", async () => {
    let post500Calls = 0;
    const client500 = createHttpClient({
      maxAttempts: 3,
      sleep: async () => undefined,
      fetchImpl: async () => {
        post500Calls += 1;
        return new Response("boom", { status: 500 });
      },
    });

    const res500 = await client500.request("https://api.example.test/orders", {
      method: "POST",
      body: JSON.stringify({ amount: 100 }),
    });
    expect(post500Calls).toBe(1);
    expect(res500.attempts).toBe(1);
    expect(res500.response.status).toBe(500);

    let post429Calls = 0;
    const delays: number[] = [];
    const client429 = createHttpClient({
      maxAttempts: 3,
      maxDelayMs: 5_000,
      sleep: async (ms) => {
        delays.push(ms);
      },
      fetchImpl: async () => {
        post429Calls += 1;
        if (post429Calls === 1) {
          return new Response("slow down", {
            status: 429,
            headers: { "retry-after": "2" },
          });
        }
        return new Response("created", { status: 201 });
      },
    });

    const res429 = await client429.request("https://api.example.test/orders", {
      method: "POST",
      body: JSON.stringify({ amount: 100 }),
    });
    expect(post429Calls).toBe(2);
    expect(res429.response.status).toBe(201);
    expect(delays).toStrictEqual([2_000]);
  });

  it("never retries non-replayable streams and returns 429 immediately when Retry-After exceeds maxRetryAfterMs", async () => {
    expect(isReplayableBody("hello")).toBe(true);
    expect(isReplayableBody(new Uint8Array([1, 2]))).toBe(true);
    expect(isReplayableBody(Readable.from(["chunk"]))).toBe(false);
    expect(
      isReplayableBody({
        async *[Symbol.asyncIterator]() {
          yield "chunk";
        },
      }),
    ).toBe(false);

    let streamCalls = 0;
    const streamClient = createHttpClient({
      maxAttempts: 3,
      sleep: async () => undefined,
      fetchImpl: async () => {
        streamCalls += 1;
        return new Response("busy", { status: 429, headers: { "retry-after": "1" } });
      },
    });
    const streamRes = await streamClient.request("https://api.example.test/upload", {
      method: "POST",
      body: new Blob(["chunk"]).stream(),
    });
    expect(streamCalls).toBe(1);
    expect(streamRes.response.status).toBe(429);

    let longCalls = 0;
    const sleeps: number[] = [];
    const longClient = createHttpClient({
      maxAttempts: 3,
      maxRetryAfterMs: 5_000,
      sleep: async (ms) => {
        sleeps.push(ms);
      },
      fetchImpl: async () => {
        longCalls += 1;
        return new Response("rate limited", { status: 429, headers: { "retry-after": "120" } });
      },
    });
    const longRes = await longClient.request("https://api.example.test/items");
    expect(longCalls).toBe(1);
    expect(longRes.response.status).toBe(429);
    expect(sleeps).toStrictEqual([]);
  });
});

describe("parseRetryAfterMs & redactHeaders", () => {
  it.each(["0", "-1", "0.5", "1.5", "Thu, 01 Jan 2026 00:00:00 GMT"])(
    "backs off all the same when Retry-After is %s",
    async (retryAfter) => {
      const delays: number[] = [];
      const client = createHttpClient({
        baseDelayMs: 100,
        random: () => 0.5,
        sleep: async (ms) => {
          delays.push(ms);
        },
        fetchImpl: async () => new Response("busy", { status: 429, headers: { "retry-after": retryAfter } }),
      });
      await client.request("https://api.example.test/items");
      expect(delays).toStrictEqual([50, 100]);
    },
  );

  it("parses delta-seconds and HTTP-dates clamped to maxDelayMs", () => {
    expect(parseRetryAfterMs("3", 10_000)).toBe(3_000);
    expect(parseRetryAfterMs("999", 5_000)).toBe(5_000);
    const now = Date.UTC(2026, 0, 1, 0, 0, 0);
    expect(parseRetryAfterMs("Thu, 01 Jan 2026 00:00:04 GMT", 10_000, now)).toBe(4_000);
    expect(parseRetryAfterMs("Thursday, 01-Jan-26 00:00:04 GMT", 10_000, now)).toBe(4_000);
    expect(parseRetryAfterMs("invalid", 10_000, now)).toBeUndefined();
  });

  it("redacts sensitive headers while preserving correlation headers", () => {
    const safe = redactHeaders({
      authorization: "Bearer super-secret",
      "x-api-key": "sk_live_123",
      "x-auth": "example",
      "x-session-id": "example",
      "x-jwt-assertion": "example",
      "x-author-id": "usr_1",
      "x-client-request-id": "req-1",
      "content-type": "application/json",
    });
    expect(safe).toStrictEqual({
      authorization: "[REDACTED]",
      "x-api-key": "[REDACTED]",
      "x-auth": "[REDACTED]",
      "x-session-id": "[REDACTED]",
      "x-jwt-assertion": "[REDACTED]",
      "x-author-id": "usr_1",
      "x-client-request-id": "req-1",
      "content-type": "application/json",
    });
  });
});
