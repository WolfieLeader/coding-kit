# no-local-date-string

Give a date text its time zone.

**Severity:** 🟡 Medium · **Stack:** Core TypeScript · **Runs:** Prod only

## Why

`new Date("2026-01-01T10:00")` is ten o'clock wherever the machine is, so the server and your laptop get two different moments.

## ❌ Bad

```ts
const start = new Date("2026-01-01T10:00");
```

This form isn't part of the standard, so engines read it differently.

```ts
const start = new Date("Jan 1, 2026");
```

## ✅ Good

```ts
const start = new Date("2026-01-01T10:00:00Z");
```

```ts
const start = new Date("2026-01-01T10:00:00+02:00");
```

## Details

Refuse timezone-less date-time literals and ambiguous `Date` parsing.
