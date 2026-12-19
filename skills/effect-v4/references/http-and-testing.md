# Effect 4: HTTP Edges, Retries, and Testing

## 1. Running Effects at the Hono Route Edge

Execute `Effect.runPromiseExit` **once** at the HTTP boundary (see `templates/setups/hono-service.ts`) and map typed failures to deterministic HTTP statuses while keeping unexpected defects opaque (`500`, logged with request ID, zero stack trace in the response):

```ts
import { Cause, Effect, Exit } from "effect";

export async function runRouteEffect<A, E>(
  effect: Effect.Effect<A, E>,
  mapError: (error: E) => Response,
): Promise<Response> {
  const exit = await Effect.runPromiseExit(effect);
  if (Exit.isSuccess(exit)) {
    return Response.json(exit.value, { status: 200 });
  }
  const failure = Cause.findErrorOption(exit.cause);
  if (failure._tag === "Some") {
    return mapError(failure.value);
  }
  return Response.json(
    { error: "internal_error" },
    { status: 500, headers: { "cache-control": "no-store" } },
  );
}
```

## 2. Outbound HTTP & Retry Discipline

- Always set a per-attempt deadline (`Effect.timeout` and/or `AbortSignal.timeout(ms)`) and `redirect: "manual"`.
- Propagate a stable `x-client-request-id` across retries so upstream logs correlate all attempts.
- Retry **only** idempotent reads (`GET`/`HEAD`/`OPTIONS`) on transient `5xx`/network errors, or explicit `429` honoring `Retry-After`. Never auto-retry `POST`/`PATCH`/`DELETE` on `5xx`.
- Never execute outbound `fetch` calls inside a database transaction — compute/fetch before opening the transaction or dispatch via a transactional outbox/queue (`templates/setups/queues.ts`).

## 3. Deterministic Testing

- Provide fake in-memory `Layer`s for external services instead of patching globals or sleeping on real clocks (`coding-kit/no-real-time-wait-in-tests` and `coding-kit/no-leaky-test-globals`).
- Always `await Effect.runPromise(...)` or `await Effect.runPromiseExit(...)` in test bodies — unawaited Effects pass vacuously without running assertions.
- Use `Effect.exit` + `Exit.isFailure` when asserting expected tagged failures so accidental defects still fail the test loudly.
