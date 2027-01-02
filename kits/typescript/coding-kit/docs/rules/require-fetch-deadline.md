# require-fetch-deadline

Give every request a time limit.

**Severity:** 🟠 High · **Stack:** Services · **Runs:** Prod only

## Why

`fetch` waits as long as the other side likes, so one slow server can hold all your requests. In a service, a followed redirect also carries keys to another host.

## ❌ Bad

```ts
const res = await fetch(url, { redirect: "error" });
```

The spread comes last, so it can take the limit away again.

```ts
const res = await fetch(url, { signal: AbortSignal.timeout(5_000), redirect: "error", ...init });
```

One signal for the life of the client fires once, and then every command fails.

```ts
import { Redis } from "@upstash/redis";

export const redis = new Redis({ url, token, signal: AbortSignal.timeout(2_000) });
```

## ✅ Good

```ts
const res = await fetch(url, { signal: AbortSignal.timeout(5_000), redirect: "error" });
```

```ts
import { Redis } from "@upstash/redis";

export const redis = new Redis({ url, token, signal: () => AbortSignal.timeout(2_000) });
```

## Options

The examples use:

```json
{
  "requireManualRedirect": true
}
```

The kit sets `requireManualRedirect` for services. The rule then also wants `redirect: "error"` or `"manual"`.

## Details

Require a `signal` on `fetch()`, and in services `redirect: "error"` or `"manual"` where the address is open or a key goes along. A page that asks its own site passes. Also a `signal` on every Upstash `Redis` client (a function at module scope), and `defaultTimeoutMs` on Connect transports. `new URL(path, base)` is its own site only when the base is: `location`, `import.meta.url` or the request's URL. A browser extension's `runtime.getURL()` passes, and so do an address that starts at the browser's own `location.origin` or `location.pathname`, and a service worker that hands on the `event.request` of its own `fetch` event (`self.addEventListener`). A parameter named `document`, or a `const self = this`, is not the browser's. An address that can have two forms (`isLocal ? "/api" : API_URL`) passes only when each is the site's own.
