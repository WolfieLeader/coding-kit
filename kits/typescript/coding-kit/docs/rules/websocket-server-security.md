# websocket-server-security

Check who opens a WebSocket, how much they send and whether they are still there.

**Severity:** 🟠 High · **Stack:** Security, Hono · **Runs:** Backend (prod)

## Why

CORS doesn't cover WebSockets, so any page can open one with your visitor's cookies unless the server checks `Origin`. `ws` also takes messages of up to 100 MiB, and never notices a client that is gone.

## ❌ Bad

```ts
import { upgradeWebSocket } from "@hono/bun";

app.get("/ws", upgradeWebSocket(() => ({ onMessage() {} })));
```

## ✅ Good

```ts
import { upgradeWebSocket } from "@hono/bun";

app.get(
  "/ws",
  async (c, next) => {
    if (!ALLOWED_ORIGINS.has(c.req.header("Origin"))) return c.text("Forbidden", 403);
    await next();
  },
  upgradeWebSocket(() => ({ onMessage() {} })),
);
```

## Details

Block WebSocket upgrades (`ws`, Bun `server.upgrade`, Hono `upgradeWebSocket`, Workers `WebSocketPair`) in a file that never compares `Origin` with anything (a log line is no check), `ws` servers without `maxPayload` (100 MiB default) or a ping heartbeat, a `verifyClient` that accepts everyone, and Durable Object sockets kept in `this.*` collections that hibernation empties.
