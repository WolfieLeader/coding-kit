import { describe, expect, it } from "vitest";

import {
  createIdempotentHandler,
  createInMemoryIdempotencyStore,
  processQueueBatch,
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

/** Fake downstream payment provider that counts REAL charges and deduplicates by idempotency key. */
function createFakePaymentProvider() {
  const seenKeys = new Map<string, string>();
  let totalCharges = 0;
  return {
    charge(idempotencyKey: string, invoiceId: string): { readonly chargeId: string; readonly replayed: boolean } {
      const existing = seenKeys.get(idempotencyKey);
      if (existing !== undefined) {
        return { chargeId: existing, replayed: true };
      }
      totalCharges += 1;
      const chargeId = `ch_${String(totalCharges)}_${invoiceId}`;
      seenKeys.set(idempotencyKey, chargeId);
      return { chargeId, replayed: false };
    },
    get charges(): number {
      return totalCharges;
    },
  };
}

describe("createIdempotentHandler (fenced lease + durable completion + provider idempotency)", () => {
  it("charges exactly once across deliveries at t=0, t=1s (in-flight), and t=301s (after lease TTL)", async () => {
    let nowMs = 0;
    const store = createInMemoryIdempotencyStore(() => nowMs);
    const provider = createFakePaymentProvider();

    let releaseFirstWorker: (() => void) | undefined;
    const firstWorkerStarted = new Promise<void>((resolve) => {
      releaseFirstWorker = resolve;
    });
    let allowFirstWorkerToFinish: (() => void) | undefined;
    const gate = new Promise<void>((resolve) => {
      allowFirstWorkerToFinish = resolve;
    });

    const handle = createIdempotentHandler<{ readonly invoiceId: string; readonly cents: number }>(
      store,
      async (job, ctx) => {
        if (ctx.fencingToken === 1) {
          releaseFirstWorker?.();
          await gate;
        }
        provider.charge(ctx.idempotencyKey, job.payload.invoiceId);
        await ctx.commitComplete();
      },
      { leaseTtlSeconds: 300 },
    );

    const p1 = handle(makeJob(1));
    await firstWorkerStarted;

    nowMs = 1_000;
    await expect(handle(makeJob(2))).rejects.toThrow("in flight");

    nowMs = 10_000;
    allowFirstWorkerToFinish?.();
    expect(await p1).toBe("processed");

    // Delivery 3 at t = 301s (past the 300s lease TTL): durable completion still blocks redelivery!
    nowMs = 301_000;
    expect(await handle(makeJob(3))).toBe("duplicate");
    expect(provider.charges).toBe(1);
  });

  it("rejects completion after lease expiry even with NO competing worker, and prevents double charges across competing workers", async () => {
    // 1. Expired lease without any second claimant must still be fenced out by `complete()`.
    let soloNowMs = 0;
    const soloStore = createInMemoryIdempotencyStore(() => soloNowMs);
    const soloHandle = createIdempotentHandler(
      soloStore,
      async (_job, ctx) => {
        soloNowMs = 6_000; // exceeds 5s lease TTL
        const ok = await ctx.commitComplete();
        expect(ok).toBe(false);
      },
      { leaseTtlSeconds: 5 },
    );
    await expect(soloHandle(makeJob(1))).rejects.toThrow("lease expired");

    // 2. Lease expires mid-charge while worker 2 claims and completes:
    //    using stable `ctx.idempotencyKey` keeps real provider charges === 1,
    //    whereas passing per-attempt `fencingToken` would double-charge (proved below).
    let nowMs = 0;
    const store = createInMemoryIdempotencyStore(() => nowMs);
    const provider = createFakePaymentProvider();

    let resumeStaleWorker: (() => void) | undefined;
    const staleGate = new Promise<void>((resolve) => {
      resumeStaleWorker = resolve;
    });
    let markStaleClaimed: (() => void) | undefined;
    const staleClaimed = new Promise<void>((resolve) => {
      markStaleClaimed = resolve;
    });

    const handle = createIdempotentHandler<{ readonly invoiceId: string; readonly cents: number }>(
      store,
      async (job, ctx) => {
        if (ctx.fencingToken === 1) {
          markStaleClaimed?.();
          await staleGate;
        }
        provider.charge(ctx.idempotencyKey, job.payload.invoiceId);
        await ctx.commitComplete();
      },
      { leaseTtlSeconds: 60 },
    );

    const worker1 = handle(makeJob(1));
    await staleClaimed;

    nowMs = 61_000;
    expect(await handle(makeJob(2))).toBe("processed");
    expect(provider.charges).toBe(1);

    resumeStaleWorker?.();
    await expect(worker1).rejects.toThrow("lease expired");
    expect(provider.charges).toBe(1);

    // 3. Crash after external charge before local commit: retry replays provider idempotently and commits once.
    const crashNowMs = 0;
    const crashStore = createInMemoryIdempotencyStore(() => crashNowMs);
    const crashProvider = createFakePaymentProvider();
    let crashedOnce = false;
    const crashHandle = createIdempotentHandler<{ readonly invoiceId: string; readonly cents: number }>(
      crashStore,
      async (job, ctx) => {
        crashProvider.charge(ctx.idempotencyKey, job.payload.invoiceId);
        if (!crashedOnce) {
          crashedOnce = true;
          throw new Error("simulated worker crash before local commit");
        }
        await ctx.commitComplete();
      },
      { leaseTtlSeconds: 60 },
    );

    await expect(crashHandle(makeJob(1))).rejects.toThrow(/simulated worker crash/);
    expect(crashProvider.charges).toBe(1);
    expect(await crashHandle(makeJob(2))).toBe("processed");
    expect(crashProvider.charges).toBe(1);
    expect(await crashHandle(makeJob(3))).toBe("duplicate");
    expect(crashProvider.charges).toBe(1);
    // 3. Stale fencing token cannot complete or release a lease currently held by a newer worker.
    let tokenNowMs = 0;
    const tokenStore = createInMemoryIdempotencyStore(() => tokenNowMs);
    const first = await tokenStore.claim("job-fence", 5);
    expect(first.status).toBe("claimed");
    if (first.status !== "claimed") throw new Error("expected first claim");

    tokenNowMs = 6_000;
    const second = await tokenStore.claim("job-fence", 5);
    expect(second.status).toBe("claimed");
    if (second.status !== "claimed") throw new Error("expected second claim");

    // Stale worker (token 1) tries to complete AND release while worker 2 (token 2) holds an unexpired lease:
    expect(await tokenStore.complete("job-fence", first.fencingToken)).toBe(false);
    await tokenStore.release("job-fence", first.fencingToken);
    // Worker 2's lease must still be intact and completable!
    expect(await tokenStore.complete("job-fence", second.fencingToken)).toBe(true);
    expect((await tokenStore.claim("job-fence", 5)).status).toBe("completed");
  });
});

describe("processQueueBatch with an idempotent handler", () => {
  /** Delivers the job once more at the given time, and says what became of the message. */
  function setup() {
    let nowMs = 0;
    let runs = 0;
    const store = createInMemoryIdempotencyStore(() => nowMs);
    const handle = createIdempotentHandler(store, async () => {
      runs += 1;
    });
    const deliver = async (atMs: number): Promise<"acked" | "retried" | undefined> => {
      nowMs = atMs;
      let outcome: "acked" | "retried" | undefined;
      const message = {
        id: "msg_1",
        body: makeJob(1),
        attempts: 1,
        timestamp: new Date(0),
        ack: () => {
          outcome = "acked";
        },
        retry: () => {
          outcome = "retried";
        },
      };
      await processQueueBatch(
        [message],
        async (m) => {
          await handle(m.body);
        },
        () => undefined,
      );
      return outcome;
    };
    return { store, deliver, runs: () => runs };
  }

  it("runs a job whose worker was killed, once its lease is over", async () => {
    const { store, deliver, runs } = setup();
    await store.claim(makeJob(1).idempotencyKey, 300); // The first worker claims it, and never comes back.
    expect(await deliver(30_000)).toBe("retried");
    expect(runs()).toBe(0);
    expect(await deliver(301_000)).toBe("acked");
    expect(runs()).toBe(1);
  });

  it("acknowledges a job that is already done", async () => {
    const { deliver, runs } = setup();
    expect(await deliver(0)).toBe("acked");
    expect(await deliver(1_000)).toBe("acked");
    expect(runs()).toBe(1);
  });
});
