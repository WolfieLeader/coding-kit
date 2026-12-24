# no-unconditional-self-recursion

Refuses a function that always calls itself.

**Severity:** 🟡 Medium · **Stack:** Core TypeScript · **Runs:** Always

## Why

With no way out it runs until the stack is full and the program crashes.

## ❌ Bad

```ts
function depth(node: Node): number {
  return depth(node.parent) + 1;
}
```

## ✅ Good

```ts
function depth(node: Node): number {
  if (!node.parent) return 0;
  return depth(node.parent) + 1;
}
```

## Details

Refuse functions whose unconditional entry path calls itself with no base case.
