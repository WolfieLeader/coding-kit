/**
 * Copy-and-adapt queue starter for `pg-boss` (Node + PostgreSQL), BullMQ 6 (Node + Valkey),
 * and Cloudflare Queues (Workers).
 *
 * Every broker delivers at-least-once: handlers MUST be idempotent and keyed by a stable
 * caller-supplied `idempotencyKey` (for example, `invoice.paid:<invoiceId>`).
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
  enqueue(payload: TPayload, options: EnqueueOptions): Promise<{ readonly jobId: string }>;
}

export interface IdempotencyStore {
  /** Returns `true` if this key was newly claimed; `false` if already completed/in-flight. */
  claim(key: string, ttlSeconds: number): Promise<boolean>;
  release(key: string): Promise<void>;
}

export interface IdempotentWorkerOptions {
  readonly claimTtlSeconds?: number;
  readonly onDuplicate?: (key: string) => void;
}

/**
 * Wrap any queue consumer (pg-boss, BullMQ, or Cloudflare Queue batch handler) so duplicate
 * deliveries become safe no-ops and transient failures release the claim for retry.
 */
export function createIdempotentHandler<TPayload>(
  store: IdempotencyStore,
  handler: (job: QueueJob<TPayload>) => Promise<void>,
  options: IdempotentWorkerOptions = {},
): (job: QueueJob<TPayload>) => Promise<"processed" | "duplicate"> {
  const claimTtlSeconds = options.claimTtlSeconds ?? 300;
  return async (job) => {
    const claimed = await store.claim(job.idempotencyKey, claimTtlSeconds);
    if (!claimed) {
      options.onDuplicate?.(job.idempotencyKey);
      return "duplicate";
    }
    try {
      await handler(job);
      return "processed";
    } catch (err) {
      await store.release(job.idempotencyKey);
      throw err;
    }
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
  ack(): void;
  retry(options?: { readonly delaySeconds?: number }): void;
}

export async function processQueueBatch<TPayload>(
  messages: readonly CloudflareQueueMessage<TPayload>[],
  handleOne: (msg: CloudflareQueueMessage<TPayload>) => Promise<void>,
): Promise<{ readonly acked: number; readonly retried: number }> {
  let acked = 0;
  let retried = 0;
  for (const msg of messages) {
    try {
      await handleOne(msg);
      msg.ack();
      acked += 1;
    } catch {
      const backoffSeconds = Math.min(300, 2 ** Math.min(msg.attempts, 8));
      msg.retry({ delaySeconds: backoffSeconds });
      retried += 1;
    }
  }
  return { acked, retried };
}
