# no-plain-http

Call other machines over `https://` and `wss://`.

**Severity:** 🟠 High · **Stack:** Security · **Runs:** Prod only

## Why

With `http://` everyone between you and the other machine can read and change what you send and what you get: tokens, card numbers, and the code or the prices that come back.

## ❌ Bad

```ts
const rates = await fetch("http://api.example.com/rates");
```

```ts
const socket = new WebSocket("ws://live.example.com/feed");
```

## ✅ Good

```ts
const rates = await fetch("https://api.example.com/rates");
```

An address inside your own network may stay.

```ts
await fetch("http://localhost:3000/health");
await fetch("http://orders.internal/list");
```

## Details

Reports `fetch`, `axios`, `got`, `ky`, `undici`, `WebSocket` and `EventSource` with an address that starts with `http://` or `ws://` and a host that the code writes down, also in `new URL(…)`, `new Request(…)` and the options of a client (`baseURL`, `prefixUrl`, `url`). Loopback, private and link-local addresses pass, and so do names without a dot, and names that end in `.internal`, `.local`, `.localhost`, `.lan`, `.svc` or `.test`. An address from the config isn't seen: check it where you read it.
