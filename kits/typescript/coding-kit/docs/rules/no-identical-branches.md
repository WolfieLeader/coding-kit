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

Two things look the same and pass. `isNew ? (x satisfies NewOrder) : (x satisfies Order)` checks another type in each branch. `if (typeof x === "string") send(x); else send(x);` picks another overload of `send` in each one: TypeScript takes none for both types together. `instanceof`, `in` and `Array.isArray(x)` count as such a question too, and the branch has to be that one statement, with `x` itself handed over.
