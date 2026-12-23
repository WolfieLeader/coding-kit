# no-write-only-collection

Refuses a local list, set or map that is filled and never read.

**Severity:** ⚪ Low · **Stack:** Core TypeScript · **Runs:** Always

## Why

It is work for nothing, and most often the line that should use it is missing.

## ❌ Bad

```ts
function check(rows: Row[]) {
  const errors: string[] = [];
  for (const row of rows) {
    if (!row.id) errors.push("missing id");
  }
}
```

## ✅ Good

```ts
function check(rows: Row[]) {
  const errors: string[] = [];
  for (const row of rows) {
    if (!row.id) errors.push("missing id");
  }
  return errors;
}
```

## Details

Refuse local arrays, Sets, or Maps that are populated but never read, returned, or passed.
