# A WebSocket server checks where the page came from

CORS doesn't cover WebSockets. A server that accepts every `Origin` lets any web page open the socket with the visitor's cookies.

Checked by `websocket-server-security` (TypeScript) and `websocketorigin` (Go).

> **No Python case:** its kit has no rule to compare yet.

> **No Blood case:** the kit has no rule for it yet.

> **No Rust case:** the Rust kit has no dedicated rule for this invariant yet.

## Bad: every origin is accepted

```ts
import { upgradeWebSocket } from "hono/cloudflare-workers";
import { app } from "./app.ts";

app.get("/socket", upgradeWebSocket(() => ({ onMessage: (_, socket) => socket.send("hello") }))); // bad
```

```go
package socket

import (
	"net/http"

	"github.com/coder/websocket"
)

func accept(w http.ResponseWriter, r *http.Request) {
	_, _ = websocket.Accept(w, r, &websocket.AcceptOptions{InsecureSkipVerify: true}) // bad
}
```

## Bad: a check that says yes to everyone

```ts
import { WebSocketServer } from "ws";
import { heartbeat, server } from "./server.ts";

export const sockets = new WebSocketServer({ server, maxPayload: 1024, verifyClient: () => true }); // bad
sockets.on("connection", heartbeat);

const allow = (_: unknown, done: (isAllowed: boolean) => void) => {
  done(true);
};
export const others = new WebSocketServer({ server, maxPayload: 1024, verifyClient: allow }); // bad
others.on("connection", heartbeat);
```

```go
package socket

import (
	"net/http"

	"github.com/coder/websocket"
)

func accept(w http.ResponseWriter, r *http.Request) {
	_, _ = websocket.Accept(w, r, &websocket.AcceptOptions{OriginPatterns: []string{"*"}}) // bad
}
```

## Good: a list of our own origins

```ts
import { upgradeWebSocket } from "hono/cloudflare-workers";
import { app } from "./app.ts";

const ORIGINS = new Set(["https://app.example.com"]);

app.get("/socket", async (c, next) => {
  if (!ORIGINS.has(c.req.header("origin") ?? "")) return c.text("Forbidden", 403);
  return upgradeWebSocket(() => ({ onMessage: (_, socket) => socket.send("hello") }))(c, next);
});
```

```go
package socket

import (
	"net/http"

	"github.com/coder/websocket"
)

func accept(w http.ResponseWriter, r *http.Request) {
	_, _ = websocket.Accept(w, r, &websocket.AcceptOptions{OriginPatterns: []string{"app.example.com"}})
}
```

## Look-alike: the list comes from the settings

```ts
import { upgradeWebSocket } from "hono/cloudflare-workers";
import { app } from "./app.ts";
import { checkOrigin } from "./origins.ts";

app.get("/socket", checkOrigin, upgradeWebSocket(() => ({ onMessage: (_, socket) => socket.send("hello") })));
```

```go
package socket

import (
	"net/http"

	"github.com/coder/websocket"
)

func accept(w http.ResponseWriter, r *http.Request, origins []string) {
	_, _ = websocket.Accept(w, r, &websocket.AcceptOptions{OriginPatterns: origins})
}
```
