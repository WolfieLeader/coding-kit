---
name: concurrency-and-consistency
description: Distributed systems, idempotency, fencing tokens, transactional outbox, append-only ledgers, and deterministic verification with tla-ts and @anomaly/tear.
license: MIT
---

# Concurrency, Idempotency & Consistency

Apply these patterns to payments, billing, job queues, webhooks, inventory, leases, and any multi-step workflow crossing process or network boundaries.

## 1. Idempotency & Fencing Tokens

- **Every at-least-once consumer MUST be idempotent:** key external side effects (charges, emails, webhooks) by a deterministic, job-scoped `idempotencyKey` that survives lease expiration and worker restarts.
- **Never trust wall-clock leases without fencing tokens:** every lease acquisition increments a monotonic `fencingToken`; every downstream storage mutation or completion (`complete`, `release`) MUST verify both `fencingToken === current` AND `leaseExpiresAt > now` atomically (`templates/setups/queues.ts`).
- **Commit after side effect, keep retries inside provider key window:** committing before calling the external provider loses work on crash; retrying after the provider's idempotency window expires risks double execution.

## 2. Transactional Outbox & Append-Only Ledgers

- When a database write must emit an event or enqueue a job, write the domain row and the outbox/queue row in the **same PostgreSQL transaction** (`pg-boss` or an outbox table) so neither succeeds without the other.
- Model financial balances, credits, and audit trails as **append-only ledgers** (never `UPDATE balance = balance - x` without a ledger entry or `DELETE` audit rows — enforce with `coding-kit/no-append-only-writes`).
- Store money strictly in integer minor units (`bigint`), never IEEE-754 floating-point `number`.

## 3. Object Storage Concurrency & Security (AWS S3 & Cloudflare R2)

- **Atomic conditional writes (no external lock required):** use S3 `If-None-Match: "*"` (create-if-absent) or `If-Match: "<ETag>"` (optimistic concurrency update) — and on Cloudflare Workers R2 bindings, `onlyIf: { exists: false }` or `onlyIf: { etag }` — on `PutObject`, `CompleteMultipartUpload`, and `CopyObject`. Handle HTTP `412 Precondition Failed` explicitly as a lost race.
- **Private buckets & bounded presigned URLs:** keep buckets private by default; issue short-lived presigned URLs bound to exact `Content-Type`, max `Content-Length`, and SHA-256 checksums.
- **Server-generated keys:** never construct object keys directly from raw user input or filenames (prevents path traversal and cross-tenant overwrite); derive keys from validated tenant/resource IDs.

## 4. Prove Every Protocol Before Shipping

- **Zero-JVM TLA+ (`tla-ts`):** write a small `*.tla.ts` model covering worker crashes, lease expiration, and duplicate delivery, AND include **mutant-kill tests** (`templates/formal/verify-tla.test.ts`) proving each guard actually catches a bug when removed.
- **Deterministic Model-Based Testing (`@anomaly/tear`):** test real application handlers against a simple reference model with planted-bug verification (`--plant-bug` must fail, `--fixed` must pass) and deterministic replay tokens (`templates/testing/tear-model.ts`).
- **Explicit capabilities:** inject `Clock`, `Rng`, and `IdempotencyStore` so race-condition tests run deterministically in milliseconds with zero real sleeps.
