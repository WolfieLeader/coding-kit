# no-constant-lookup

Refuses a lookup or a comparison that always gives the same answer.

**Severity:** 🟡 Medium · **Stack:** Core TypeScript · **Runs:** Always

## Why

`includes({ id: 1 })` looks for that very object, which was made a moment ago and is in no list. A length is never below zero.

## ❌ Bad

```ts
list.includes({ id: 1 });
```

```ts
if (list.length < 0) {
  showEmpty();
}
```

## ✅ Good

```ts
list.some((item) => item.id === 1);
```

```ts
if (list.length === 0) {
  showEmpty();
}
```

## Details

Refuse `.includes({})`/`.indexOf([])` reference-identity traps and `.length < 0` / `indexOf() >= -1` constant comparisons.
