# no-identical-branches

Refuses an `if` or a `? :` that does the same thing both ways.

**Severity:** 🟡 Medium · **Stack:** Core TypeScript · **Runs:** Always

## Why

One of the two branches was meant to be different, or the condition isn't needed.

## ❌ Bad

```ts
const label = isOpen ? "Open" : "Open";
```

## ✅ Good

```ts
const label = isOpen ? "Open" : "Closed";
```

## Details

Refuse `if`/`else` and ternary expressions with identical branches.
