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
