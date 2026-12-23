# no-boolean-sort-comparator

Return a number from a sort function, not `true` or `false`.

**Severity:** 🟡 Medium · **Stack:** Core TypeScript · **Runs:** Always

## Why

`false` counts as 0, "these are equal", so the list comes out in the wrong order.

## ❌ Bad

```ts
items.sort((a, b) => a.score > b.score);
```

## ✅ Good

```ts
items.sort((a, b) => a.score - b.score);
```

```ts
items.sort((a, b) => a.name.localeCompare(b.name));
```

## Details

Refuse `.sort()`/`.toSorted()` comparators returning boolean comparisons (`a > b`).
