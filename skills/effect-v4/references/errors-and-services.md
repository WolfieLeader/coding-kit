# Effect 4: Errors, Services, and Layers

## 1. Domain Errors (`Data.TaggedError`)

Define explicit, narrow errors with `Data.TaggedError` so callers recover with `Effect.catchTag` and never match error message strings:

```ts
import { Data, Effect } from "effect";

export class UserNotFoundError extends Data.TaggedError("UserNotFoundError")<{
  readonly userId: string;
}> {}

export class DatabaseUnavailableError extends Data.TaggedError("DatabaseUnavailableError")<{
  readonly operation: string;
  readonly cause: unknown;
}> {}
```

Rules:
- Never use `Effect.fail("not found")` or `Effect.fail(new Error(...))`.
- Never use `Effect.promise` for database, cache, file, or network I/O — `Effect.promise` converts rejections into untyped defects. Always use `Effect.tryPromise({ try, catch })`.
- Never return `Effect.succeed(...)` or `Effect.fail(...)` directly inside `Effect.gen` without `yield*`.

## 2. Wrapping Drizzle + Zod Boundaries

Keep SQL in Drizzle and input validation in Zod 4; wrap I/O once inside a thin repository service:

```ts
import { Effect } from "effect";
import { eq } from "drizzle-orm";

export function findUserById(db: AppDb, userId: string) {
  return Effect.tryPromise({
    try: () =>
      db
        .select({ id: users.id, email: users.email })
        .from(users)
        .where(eq(users.id, userId))
        .limit(1),
    catch: (cause) => new DatabaseUnavailableError({ operation: "findUserById", cause }),
  }).pipe(
    Effect.flatMap((rows) => {
      const user = rows[0];
      return user === undefined
        ? Effect.fail(new UserNotFoundError({ userId }))
        : Effect.succeed(user);
    }),
  );
}
```

## 3. Dependency Injection (`Context.Service` / `Layer`)

- Declare one capability per `Context.Service` tag (for example `UserRepo`, `BillingGateway`, `Clock`).
- Compose live implementations in a single `AppLayer` built once at startup (not per request) so connection pools and scoped finalizers are shared.
- Avoid `Effect.catchAll` swallowing unknown errors into `Effect.void` or `null`; map only known tags with `Effect.catchTag` or `Effect.catchTags`.
- Prefer `Effect.acquireRelease` + `Effect.scoped` for sockets, file handles, and locks instead of manual `try/finally`.
- Extend `"coding-kit/tsconfig/effect.json"` and run `effect-tsgo tsrs --noEmit` in CI so the compiler enforces `floatingEffect`, `missingEffectContext`, and `missingEffectError`.
