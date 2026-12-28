# no-type-predicates

Let a schema prove a type, not a hand-written `x is T`.

**Severity:** ⚪ Low · **Stack:** Core TypeScript · **Runs:** Opt-in (prod)

## Why

TypeScript believes a type predicate without checking it, so a wrong one is a cast in disguise. The rule turns on when you name the files that may have them, in `paths.schemaBoundary`.

## ❌ Bad

```ts
// src/users/check.ts
export function isUser(value: unknown): value is User {
  return typeof value === "object";
}
```

## ✅ Good

```ts
// src/users/check.ts
export const parseUser = (value: unknown) => zUser.parse(value);
```

```ts
// src/core/parser.ts
export function isNode(value: unknown): value is Node {
  return typeof value === "object" && value !== null && "type" in value;
}
```

```ts
// src/http/errors.ts
export const isAbortError = (error: unknown): error is DOMException => error instanceof DOMException;
```

## Options

The examples use:

```json
{
  "allowPaths": [
    "src/core"
  ]
}
```

## Details

Refuse `x is T` / `asserts x is T` type predicates outside the files that `paths.schemaBoundary` names; parse with a schema instead. Naming them turns the rule on.

A function that returns `x instanceof T` for its own `x is T` passes in every file: the program checks what the type says. It may ask for more, `error instanceof ApiError && error.status === 429`. It may not ask for less: `value instanceof User || isRecord(value)`, another class, one class of `error is ApiError | DbError`, `asserts x is T`, and `value is Map<string, User>`, where nobody looked into the map, are reported.

`disallowIsHelpers: true` also reports an `isX` function of one parameter that only checks a type, a pattern or a fixed set of values, which a schema does too: `typeof value === "string"`, `method === "GET" || method === "HEAD"`, `KINDS.has(kind)` for a set of this file. `value instanceof Error` passes, and so does a question about a field, `door.state === "open"`.

`disallowInstanceofGuards: true` reports `x instanceof T` guards too, for a project that keeps every guard in `paths.schemaBoundary`.
