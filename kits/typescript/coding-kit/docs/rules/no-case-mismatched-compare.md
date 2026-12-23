# no-case-mismatched-compare

Refuses a comparison that can never be true because of upper and lower case.

**Severity:** 🟡 Medium · **Stack:** Core TypeScript · **Runs:** Always

## Why

A lowercased text never equals `".PNG"`, so the branch is dead and nobody notices.

## ❌ Bad

```ts
if (extension.toLowerCase() === ".PNG") {
  resize();
}
```

## ✅ Good

```ts
if (extension.toLowerCase() === ".png") {
  resize();
}
```

## Details

Refuse comparing `.toLowerCase()` against uppercase literals (or `.toUpperCase()` against lowercase).
