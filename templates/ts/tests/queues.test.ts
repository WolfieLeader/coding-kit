import { describe, expect, it } from "vitest";
import {
  createIdempotentHandler,
  createInMemoryIdempotencyStore,
  type QueueJob,
} from "../../setups/queues.ts";

function makeJob(attempt: number): QueueJob<{ readonly invoiceId: string; readonly cents: number }> {
  return {
    id: `job-${String(attempt)}`,
    name: "invoice.charge",
    idempotencyKey: "invoice.charge:inv_123",
    payload: { invoiceId: "inv_123", cents: 4_900 },
    attempt,
    enqueuedAtIso: "2026-12-19T00:00:00.000Z",
  };
}

describe("createIdempotentHandler (fenced lease + durable completion)", () => {
  it("charges exactly once across deliveries at t=0, t=1s (in-flight), and t=301s (after lease TTL)", async () => {
    let nowMs = 0;
    const store = createInMemoryIdempotencyStore(() => nowMs);
    let charges = 0;

    let releaseFirstWorker: (() => void) | undefined;
    const firstWorkerStarted = new Promise<void>((resolve) => {
      releaseFirstWorker = resolve;
    });
    let allowFirstWorkerToFinish: (() => void) | undefined;
    const gate = new Promise<void>((resolve) => {
      allowFirstWorkerToFinish = resolve;
    });

    const handle = createIdempotentHandler(
      store,
      async (_job, ctx) => {
        if (ctx.fencingToken === 1) {
          releaseFirstWorker?.();
          await gate;
        }
        const ok = await ctx.commitComplete();
        if (ok) {
          charges += 1;
        }
      },
      { leaseTtlSeconds: 300 },
    );

    // Delivery 1 at t = 0: claims lease token 1 and pauses mid-flight.
    const p1 = handle(makeJob(1));
    await firstWorkerStarted;

    // Delivery 2 at t = 1s: rejected as in-flight while lease 1 is active.
    nowMs = 1_000;
    expect(await handle(makeJob(2))).toBe("in-flight");

    // Delivery 1 completes at t = 10s.
    nowMs = 10_000;
    allowFirstWorkerToFinish?.();
    expect(await p1).toBe("processed");

    // Delivery 3 at t = 301s (past the 300s lease TTL): durable completion still blocks redelivery!
    nowMs = 301_000;
    expect(await handle(makeJob(3))).toBe("duplicate");
    expect(charges).toBe(1);
  });

  it("fences out a stalled worker whose lease expired before a competing worker committed", async () => {
    let nowMs = 0;
    const store = createInMemoryIdempotencyStore(() => nowMs);
    let charges = 0;

    let resumeStaleWorker: (() => void) | undefined;
    const staleGate = new Promise<void>((resolve) => {
      resumeStaleWorker = resolve;
    });
    let markStaleClaimed: (() => void) | undefined;
    const staleClaimed = new Promise<void>((resolve) => {
      markStaleClaimed = resolve;
    });

    const handle = createIdempotentHandler(
      store,
      async (_job, ctx) => {
        if (ctx.fencingToken === 1) {
          markStaleClaimed?.();
          await staleGate;
        }
        const ok = await ctx.commitComplete();
        if (ok) {
          charges += 1;
        }
      },
      { leaseTtlSeconds: 60 },
    );

    // Worker 1 claims token 1 at t = 0 and stalls past the 60s lease TTL.
    const worker1 = handle(makeJob(1));
    await staleClaimed;

    // Worker 2 claims token 2 at t = 61s and commits the charge.
    nowMs = 61_000;
    expect(await handle(makeJob(2))).toBe("processed");
    expect(charges).toBe(1);

    // Stalled worker 1 wakes up and attempts to commit with stale token 1 -> fenced out!
    resumeStaleWorker?.();
    expect(await worker1).toBe("fenced");
    expect(charges).toBe(1);
  });
});
