# effect-server-security

Catches three Effect server mistakes: open CORS, an app rebuilt on every request, and connections that never close.

**Severity:** 🟠 High · **Stack:** Effect · **Runs:** Backend (prod)

## Why

Credentials with any origin let every site read a signed-in user's data. `toWebHandler` inside `fetch` opens new database pools on each request. Effect sets Bun's `idleTimeout` to 0, so a silent client stays for ever.

## ❌ Bad

```ts
import { HttpMiddleware } from "effect/http";

export const cors = HttpMiddleware.cors({ allowedOrigins: ["*"], credentials: true });
```

```ts
import { HttpRouter } from "effect/http";

export default {
  fetch: (request: Request) => HttpRouter.toWebHandler(App).handler(request),
};
```

```ts
import { BunHttpServer } from "@effect/platform-bun";

export const server = BunHttpServer.layer({ port: 3000 });
```

## ✅ Good

```ts
import { HttpMiddleware } from "effect/http";

export const cors = HttpMiddleware.cors({
  allowedOrigins: ["https://app.example.com"],
  credentials: true,
});
```

```ts
import { HttpRouter } from "effect/http";

const { handler } = HttpRouter.toWebHandler(App);

export default { fetch: (request: Request) => handler(request) };
```

```ts
import { BunHttpServer } from "@effect/platform-bun";

export const server = BunHttpServer.layer({ port: 3000, idleTimeout: 30 });
```

## Details

Block Effect `cors` with `credentials: true` and any origin, `toWebHandler` built inside `fetch` (Layers rebuilt per request), and `BunHttpServer` without `idleTimeout` (Effect sets 0).
