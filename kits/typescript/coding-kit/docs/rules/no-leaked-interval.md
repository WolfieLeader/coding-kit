# no-leaked-interval

Keep the handle of `setInterval`, so you can stop it.

**Severity:** 🟡 Medium · **Stack:** Core TypeScript · **Runs:** Prod only

## Why

A timer that nobody can clear runs until the process ends, and keeps it from ending.

## ❌ Bad

```ts
setInterval(refresh, 1000);
```

## ✅ Good

```ts
const timer = setInterval(refresh, 1000);
process.on("SIGTERM", () => clearInterval(timer));
```

```ts
setInterval(refresh, 1000).unref();
```

## Details

Require storing/returning or `.unref()`-ing `setInterval()` handles.
