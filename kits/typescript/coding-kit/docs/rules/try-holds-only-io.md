# try-holds-only-io

Keep only the call that can fail inside `Effect.tryPromise`.

**Severity:** ⚪ Low · **Stack:** Effect · **Runs:** Always (Effect files)

## Why

Whatever throws in `try` gets the error from `catch`. With the schema check in there too, a changed field is reported as "the network is down".

## ❌ Bad

```ts
import { Effect } from "effect";

const user = Effect.tryPromise({
  try: async () => userSchema.parse(await res.json()),
  catch: (cause) => new NetworkError({ cause }),
});
```

## ✅ Good

```ts
import { Effect } from "effect";

const user = Effect.tryPromise({
  try: () => res.json(),
  catch: (cause) => new NetworkError({ cause }),
}).pipe(Effect.flatMap(decodeUser));
```

```ts
import { Effect } from "effect";

const users = Effect.tryPromise({
  try: () => parsedRows.parse(db.execute(listUsers)),
  catch: (cause) => new DatabaseError({ cause }),
});
```

## Options

The examples use:

```json
{
  "wrappers": ["parsedRows"]
}
```

## Details

Keep schema `.parse()` and nested `Effect.run*()` out of `Effect.tryPromise({ try })`.

`wrappers` names your own helpers that do the I/O, when a method of theirs has the name of a schema's: `parsedRows.parse(query)` sends the query. Only that call passes. `userSchema.parse(await parsedRows.parse(query))` and a schema in the helper's callback are still reported.

A function of the same file that runs its callback in `try` counts as `try` itself: `const run = (thunk) => Effect.tryPromise({ try: thunk, catch: toError })`, and one that hands the callback to `run`. For one of another file, `importedWrappers` gives its name and the place of the callback, counted from 0: `{ "dbQuery": 0, "readRows": 1 }`.
