# fetch-body-consumed

Read the body of a response, or cancel it.

**Severity:** 🟡 Medium · **Stack:** Services · **Runs:** Backend (prod)

## Why

A body that nobody reads keeps its connection open until the garbage collector comes by, and under load you run out of connections.

## ❌ Bad

```ts
async function isUp(url: string) {
  const res = await fetch(url);
  return res.ok;
}
```

## ✅ Good

```ts
async function isUp(url: string) {
  const res = await fetch(url);
  await res.body?.cancel();
  return res.ok;
}
```

```ts
const res = await fetch(url);
const user = zUser.parse(await res.json());
```

## Details

Require reading or cancelling every awaited `fetch` response body (except `HEAD`) on a server. A browser reads to the end by itself, so a file that says `"use client"` or imports a hook from React passes, unless it answers requests too (`loader`, `GET`).
