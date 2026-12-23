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

## Details

Keep schema `.parse()` and nested `Effect.run*()` out of `Effect.tryPromise({ try })`.
