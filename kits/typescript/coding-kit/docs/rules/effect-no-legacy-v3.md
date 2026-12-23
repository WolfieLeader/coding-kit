# effect-no-legacy-v3

Use the Effect 4 names.

**Severity:** ⚪ Low · **Stack:** Effect · **Runs:** Always (Effect files)

## Why

Effect 4 renamed or removed these, and examples on the web still show the old ones.

## ❌ Bad

```ts
import { Context } from "effect";

class Database extends Context.Tag("Database")<Database, Shape>() {}
```

```ts
import { Effect } from "effect";

const safe = program.pipe(Effect.catchAll(recover));
```

## ✅ Good

```ts
import { Context, Effect } from "effect";

class Database extends Context.Service<Database, Shape>()("Database") {}

const safe = program.pipe(Effect.catch(recover));
```

## Details

Flag `ServiceMap.Service`, `Context.Tag`, `Effect.Tag`, `Cause.failureOption`, and `Effect.catchAll` in Effect v4.
