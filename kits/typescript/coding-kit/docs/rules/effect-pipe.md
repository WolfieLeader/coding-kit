# effect-pipe

Write Effect steps in the order they run.

**Severity:** ⚪ Low · **Stack:** Effect · **Runs:** Prod only (Effect files)

## Why

Nested calls read from the inside out. `.pipe(...)` and `Effect.gen` read from top to bottom.

## ❌ Bad

```ts
import { Effect } from "effect";

const names = Effect.map(Effect.flatMap(loadUser, loadTeam), (team) => team.name);
```

```ts
import { Effect } from "effect";

const same = program.pipe();
```

## ✅ Good

```ts
import { Effect } from "effect";

const names = loadUser.pipe(
  Effect.flatMap(loadTeam),
  Effect.map((team) => team.name),
);
```

```ts
import { Effect } from "effect";

const names = Effect.gen(function* () {
  const user = yield* loadUser;
  const team = yield* loadTeam(user);
  return team.name;
});
```

## Details

Enforce `.pipe(...)` / `Effect.gen` over nested combinators and auto-fix trivial `.pipe()`. Only for what the file imports from `effect`, and not for a type alone or a parameter of that name: an `Option` of fp-ts has no `.pipe`.
