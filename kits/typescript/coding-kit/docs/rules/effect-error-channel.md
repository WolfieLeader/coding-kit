# effect-error-channel

Give each failure a type, and never lose one.

**Severity:** 🟡 Medium · **Stack:** Effect · **Runs:** Prod only (Effect files)

## Why

Effect tracks failures in its types, but only when you name them. A failure without a type can't be handled by name, `Effect.die("text")` has no stack trace, and an Effect that nobody runs does nothing, silently.

## ❌ Bad

Without `catch`, the failure has no useful type.

```ts
import { Effect } from "effect";

const user = Effect.tryPromise({ try: () => fetch(url, { signal }) });
```

Every failure disappears here, a bug in `save` too.

```ts
import { Effect } from "effect";

const saved = save(order).pipe(Effect.catchCause(() => Effect.void));
```

One query per item, one after the other.

```ts
import { Effect } from "effect";

const program = Effect.gen(function* () {
  for (const id of ids) {
    yield* db.query.users.findFirst({ where: { id } });
  }
});
```

This is thrown past everything that handles typed errors.

```ts
import { Effect } from "effect";

const program = Effect.gen(function* () {
  const user = yield* loadUser;
  if (!user.isActive) throw new Error("inactive");
});
```

## ✅ Good

```ts
import { Data, Effect } from "effect";

class HttpError extends Data.TaggedError("HttpError")<{ cause: unknown }> {}

const user = Effect.tryPromise({
  try: () => fetch(url, { signal }),
  catch: (cause) => new HttpError({ cause }),
});
```

```ts
import { Effect } from "effect";

const saved = save(order).pipe(Effect.catch((error) => Effect.logError(error)));
```

```ts
import { Effect } from "effect";

const users = Effect.forEach(ids, loadUser, { concurrency: 4 });
```

## Details

It knows `Effect` by each name that an import gives it: `import { Effect as Fx } from "effect"`, `import * as Fx from "effect/Effect"`, `E.Effect` after `import * as E from "effect"`, and each function on its own: `import { tryPromise } from "effect/Effect"`. `pipe(effect, …)` counts the same as `effect.pipe(…)`, and `effect.pipe(Effect.runPromise)` runs it.

No text or caught value as a failure (`@effect/tsgo` reports a plain `new Error()`), `Effect.try*` catch mappers, bounded concurrency, no database read or request per list item (queue, polling and first-match loops pass), no rejecting `Effect.promise`, no unrun Effects. `Effect.ignore`, `Effect.catch(() => Effect.void)` and a `catchTag` drop only the failures that the types name, so they pass. `Effect.ignoreCause`, and an empty `catchCause` or `catchDefect`, also hide bugs, so they don't, except in `Effect.addFinalizer` and other clean-up, where nobody is left to tell. A loop over batches passes (`inArray(users.id, batch)`), and so does a caught value that the pipe around the generator reads.

A throw counts in each callback that Effect calls, `Effect.forEach` and `Effect.catchTag` too, also when the callback has a name of its own in this file, unless it is `async`: other code may await that one. `Effect.tryPromise(read)` has no `catch` either, so it is reported, and options that a caller hands on aren't. `Effect.all(orders.map(load), { mode: "result" })` passes: `Effect.forEach` can't give each result.

Two options, both off at first, report more than this file can prove:

- `checkNPlusOneHelpers: true` also reports a helper that runs once per item, `yield* loadUser(id)`, where nothing here shows that it asks a database.
- `checkUnboundedConcurrency: true` reports each `concurrency: "unbounded"`, also over a list that is written out or that sends no request.
