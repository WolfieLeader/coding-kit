# effect-server-security

Catches five Effect server mistakes: open CORS, an app rebuilt on every request, connections that never close, a body limit that does nothing, and requests without a deadline.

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

`Layer.provide` drops the limit without an error, so a body of any size is read.

```ts
import { Layer } from "effect";
import { HttpIncomingMessage } from "effect/http";

export const app = routes.pipe(Layer.provide(Layer.succeed(HttpIncomingMessage.MaxBodySize, 1_000_000)));
```

```ts
import { FetchHttpClient, HttpClient } from "effect/http";

export const user = HttpClient.get(url).pipe(Effect.provide(FetchHttpClient.layer));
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

```ts
import { Layer } from "effect";
import { HttpIncomingMessage } from "effect/http";

export const app = routes.pipe(Layer.provideMerge(Layer.succeed(HttpIncomingMessage.MaxBodySize, 1_000_000)));
```

```ts
import { FetchHttpClient, HttpClient } from "effect/http";

export const user = HttpClient.get(url).pipe(Effect.timeout("5 seconds"), Effect.provide(FetchHttpClient.layer));
```

## Details

Block Effect `cors` with `credentials: true` and any origin, `toWebHandler` built for each request (Layers rebuilt each time), `BunHttpServer` without `idleTimeout` (Effect sets 0), `MaxBodySize` through `Layer.provide`, and an HTTP client that never gives up.

A function runs for each request when it is a `fetch`, an exported `GET` or `POST`, or the handler of a route (`app.all("/api/*", handle)`), also by its name.

A client is reported in the file that both picks it (`FetchHttpClient.layer`, `NodeHttpClient.layerUndici`) and sends a request with it. Any timeout in that file counts, and so does a client that the file builds itself with `HttpClient.make` or `HttpClient.transform`: its caller sets the deadline.
