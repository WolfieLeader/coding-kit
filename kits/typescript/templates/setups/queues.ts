/**
 * Copy-and-adapt queue starter for `pg-boss` (Node + PostgreSQL), BullMQ 6 (Node + Valkey),
 * and Cloudflare Queues (Workers).
 *
 * Every broker delivers at-least-once and leases can expire during a slow GC pause or network
 * stall. A lease lock alone CANNOT prevent double-execution of an external side effect if a
 * worker's lease expires mid-call. Choose the contract that matches your side effect:
 * 1. **Database-local mutations:** run the domain write and `ctx.commitComplete()` inside the
 *    SAME database transaction, checking `status = 'leased' AND fencing_token = $token AND
 *    expires_at > NOW()`, and roll back if `commitComplete()` returns `false`.
 * 2. **External API side effects (e.g. Stripe charges):** pass the stable `job.idempotencyKey`
 *    (NEVER the per-attempt `fencingToken`) as the downstream provider's idempotency key, then
 *    call `ctx.commitComplete()` after the provider confirms success.
 *
 * A broker takes a normal return as "done" and deletes the job, so the handler throws whenever the
 * job isn't known to be done: another worker holds its lease, or this one lost it. Let your broker
 * retry for longer than `leaseTtlSeconds`: a job whose worker was killed runs again only after that.
 */

export interface QueueJob<TPayload> {
  readonly id: string;
  readonly name: string;
  readonly idempotencyKey: string;
  readonly payload: TPayload;
  readonly attempt: number;
  readonly enqueuedAtIso: string;
}

export interface EnqueueOptions {
  readonly idempotencyKey: string;
  readonly delaySeconds?: number;
  readonly retryLimit?: number;
}

export interface QueueProducer<TPayload> {
  enqueue: (payload: TPayload, options: EnqueueOptions) => Promise<{ readonly jobId: string }>;
}

export type ClaimResult =
  | { readonly status: "claimed"; readonly fencingToken: number }
  | { readonly status: "completed" }
  | { readonly status: "in-flight" };

export interface IdempotencyStore {
  /**
   * Attempt to acquire a time-bounded lease for `key`.
   * - Returns `{ status: "completed" }` if a durable completion record already exists.
   * - Returns `{ status: "in-flight" }` if another worker holds an unexpired lease.
   * - Returns `{ status: "claimed", fencingToken }` with a strictly increasing token otherwise.
   */
  claim: (key: string, leaseTtlSeconds: number) => Promise<ClaimResult>;

  /**
   * Persist a durable, non-expiring completion marker ONLY if `fencingToken` still matches
   * the current active lease and the key is not already completed.
   * Returns `false` if this worker was fenced out by a newer attempt or already completed.
   */
  complete: (key: string, fencingToken: number) => Promise<boolean>;

  /**
   * Release an active lease on transient failure ONLY if `fencingToken` matches,
   * so a stalled worker can never release a newer worker's active lease.
   */
  release: (key: string, fencingToken: number) => Promise<void>;
}

export interface IdempotentWorkerContext {
  /** Monotonic fencing token for this lease attempt (for DB fencing; NOT an external idempotency key). */
  readonly fencingToken: number;
  /** Stable logical idempotency key (`job.idempotencyKey`) to pass to external providers like Stripe. */
  readonly idempotencyKey: string;
  /**
   * Explicitly commit durable completion (for DB mutations, call inside the same transaction
   * as the write). Returns `false` if this lease expired or was superseded — roll back DB writes!
   */
  readonly commitComplete: () => Promise<boolean>;
}

export interface IdempotentWorkerOptions {
  readonly leaseTtlSeconds?: number;
  readonly onDuplicate?: (key: string, reason: "completed" | "in-flight" | "fenced") => void;
}

/**
 * Wrap any queue consumer (pg-boss, BullMQ, or Cloudflare Queue batch handler) with fenced
 * lease acquisition and durable completion tracking. Guarantees at-most-once execution ONLY
 * when paired with either an atomic DB transaction (`commitComplete()` in the same tx) or a
 * downstream provider idempotency key (`ctx.idempotencyKey`).
 *
 * Returns when the job is done, now or before, and throws when the broker must deliver it again.
 */
export function createIdempotentHandler<TPayload>(
  store: IdempotencyStore,
  handler: (job: QueueJob<TPayload>, ctx: IdempotentWorkerContext) => Promise<void>,
  options: IdempotentWorkerOptions = {},
): (job: QueueJob<TPayload>) => Promise<"processed" | "duplicate"> {
  const leaseTtlSeconds = options.leaseTtlSeconds ?? 300;
  return async (job) => {
    const claim = await store.claim(job.idempotencyKey, leaseTtlSeconds);
    if (claim.status === "completed") {
      options.onDuplicate?.(job.idempotencyKey, "completed");
      return "duplicate";
    }
    if (claim.status === "in-flight") {
      options.onDuplicate?.(job.idempotencyKey, "in-flight");
      throw new Error("the job is in flight in another worker");
    }

    const state = { committed: false, fenced: false };
    const commitComplete = async (): Promise<boolean> => {
      if (state.committed) return true;
      const ok = await store.complete(job.idempotencyKey, claim.fencingToken);
      if (ok) {
        state.committed = true;
      } else {
        state.fenced = true;
      }
      return ok;
    };

    try {
      await handler(job, {
        fencingToken: claim.fencingToken,
        idempotencyKey: job.idempotencyKey,
        commitComplete,
      });
      if (!state.committed && !state.fenced) {
        await commitComplete();
      }
      if (state.fenced) {
        options.onDuplicate?.(job.idempotencyKey, "fenced");
        throw new Error("the lease expired before the job was done");
      }
      return "processed";
    } catch (err) {
      if (!state.committed) {
        await store.release(job.idempotencyKey, claim.fencingToken);
      }
      throw err;
    }
  };
}

type MemoryRecord =
  | { readonly status: "completed"; readonly token: number }
  | { readonly status: "leased"; readonly token: number; readonly expiresAtMs: number };

/**
 * Reference in-memory `IdempotencyStore` for unit tests and local harnesses.
 * Production apps should back `IdempotencyStore` with a single PostgreSQL table using
 * `INSERT ... ON CONFLICT` + `WHERE status = 'leased' AND fencing_token = $token`
 * inside the same transaction as the domain mutation.
 */
export function createInMemoryIdempotencyStore(nowMs: () => number = Date.now): IdempotencyStore {
  const records = new Map<string, MemoryRecord>();
  let nextToken = 0;

  return {
    async claim(key, leaseTtlSeconds) {
      const now = nowMs();
      const existing = records.get(key);
      if (existing?.status === "completed") {
        return { status: "completed" };
      }
      if (existing?.status === "leased" && existing.expiresAtMs > now) {
        return { status: "in-flight" };
      }
      nextToken += 1;
      const fencingToken = nextToken;
      records.set(key, {
        status: "leased",
        token: fencingToken,
        expiresAtMs: now + leaseTtlSeconds * 1_000,
      });
      return { status: "claimed", fencingToken };
    },

    async complete(key, fencingToken) {
      const now = nowMs();
      const existing = records.get(key);
      if (
        existing === undefined ||
        existing.status !== "leased" ||
        existing.token !== fencingToken ||
        existing.expiresAtMs <= now
      ) {
        return false;
      }
      records.set(key, { status: "completed", token: fencingToken });
      return true;
    },

    async release(key, fencingToken) {
      const existing = records.get(key);
      if (existing?.status === "leased" && existing.token === fencingToken) {
        records.delete(key);
      }
    },
  };
}

/**
 * Recommended Cloudflare Queue consumer pattern: ack each message independently rather than
 * calling `batch.retryAll()`, so one poison message cannot starve healthy siblings.
 */
export interface CloudflareQueueMessage<TPayload> {
  readonly id: string;
  readonly body: TPayload;
  readonly attempts: number;
  readonly timestamp: Date;
  ack: () => void;
  retry: (options?: { readonly delaySeconds?: number }) => void;
}

export async function processQueueBatch<TPayload>(
  messages: readonly CloudflareQueueMessage<TPayload>[],
  handleOne: (msg: CloudflareQueueMessage<TPayload>) => Promise<void>,
  /** Logs the error: a retry hides it, and the last retry moves the message to the dead-letter queue. */
  onRetry: (msg: CloudflareQueueMessage<TPayload>, error: unknown) => void,
): Promise<{ readonly acked: number; readonly retried: number }> {
  let acked = 0;
  let retried = 0;
  for (const msg of messages) {
    try {
      await handleOne(msg);
      msg.ack();
      acked += 1;
    } catch (error) {
      onRetry(msg, error);
      const backoffSeconds = Math.min(300, 2 ** Math.min(msg.attempts, 8));
      msg.retry({ delaySeconds: backoffSeconds });
      retried += 1;
    }
  }
  return { acked, retried };
}
