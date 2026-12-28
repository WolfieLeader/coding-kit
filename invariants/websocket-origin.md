# A WebSocket server checks where the page came from

CORS doesn't cover WebSockets. A server that accepts every `Origin` lets any web page open the socket with the visitor's cookies.

Checked by `websocket-server-security` (TypeScript), `websocketorigin` (Go), `websocket-origin` (Python) and `websocket-origin` (Rust).

> **No Blood case:** the kit has no rule for it yet.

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

```py
from app.sessions import name_of
from fastapi import FastAPI, WebSocket

app = FastAPI()


@app.websocket("/socket")
async def socket(websocket: WebSocket) -> None:
    name = await name_of(websocket.cookies.get("session"))
    await websocket.accept()  # bad
    await websocket.send_text(f"hello {name}")
```

```rs
use axum::extract::ws::{WebSocket, WebSocketUpgrade};
use axum::response::Response;
use axum_extra::extract::cookie::{Cookie, CookieJar};

pub async fn socket(jar: CookieJar, ws: WebSocketUpgrade) -> Response {
    let session = jar.get("session").cloned();
    ws.on_upgrade(move |socket| greet(socket, session)) // bad
}

async fn greet(mut socket: WebSocket, session: Option<Cookie<'static>>) {
    let name = session.map(|cookie| cookie.value().to_owned()).unwrap_or_default();
    let _ = socket.send(format!("hello {name}").into()).await;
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

```py
from app.sessions import name_of
from fastapi import FastAPI, WebSocket

app = FastAPI()


def allow(_origin: str | None) -> bool:
    return True


@app.websocket("/socket")
async def socket(websocket: WebSocket) -> None:
    if not allow(websocket.headers.get("origin")):
        await websocket.close(1008)
        return
    name = await name_of(websocket.cookies.get("session"))
    await websocket.accept()  # bad
    await websocket.send_text(f"hello {name}")
```

```rs
use axum::extract::ws::{WebSocket, WebSocketUpgrade};
use axum::http::{HeaderMap, HeaderValue, StatusCode};
use axum::response::Response;
use axum_extra::extract::cookie::{Cookie, CookieJar};

fn allow(_origin: Option<&HeaderValue>) -> bool {
    true
}

pub async fn socket(headers: HeaderMap, jar: CookieJar, ws: WebSocketUpgrade) -> Result<Response, StatusCode> {
    if !allow(headers.get("origin")) {
        return Err(StatusCode::FORBIDDEN);
    }
    let session = jar.get("session").cloned();
    Ok(ws.on_upgrade(move |socket| greet(socket, session))) // bad
}

async fn greet(mut socket: WebSocket, session: Option<Cookie<'static>>) {
    let name = session.map(|cookie| cookie.value().to_owned()).unwrap_or_default();
    let _ = socket.send(format!("hello {name}").into()).await;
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

```py
from app.sessions import name_of
from fastapi import FastAPI, WebSocket

ORIGINS = frozenset({"https://app.example.com"})

app = FastAPI()


@app.websocket("/socket")
async def socket(websocket: WebSocket) -> None:
    if websocket.headers.get("origin") not in ORIGINS:
        await websocket.close(1008)
        return
    name = await name_of(websocket.cookies.get("session"))
    await websocket.accept()
    await websocket.send_text(f"hello {name}")
```

```rs
use axum::extract::ws::{WebSocket, WebSocketUpgrade};
use axum::http::{HeaderMap, StatusCode};
use axum::response::Response;
use axum_extra::extract::cookie::{Cookie, CookieJar};

const ORIGINS: [&str; 1] = ["https://app.example.com"];

pub async fn socket(headers: HeaderMap, jar: CookieJar, ws: WebSocketUpgrade) -> Result<Response, StatusCode> {
    let origin = headers.get("origin").and_then(|value| value.to_str().ok()).unwrap_or_default();
    if !ORIGINS.contains(&origin) {
        return Err(StatusCode::FORBIDDEN);
    }
    let session = jar.get("session").cloned();
    Ok(ws.on_upgrade(move |socket| greet(socket, session)))
}

async fn greet(mut socket: WebSocket, session: Option<Cookie<'static>>) {
    let name = session.map(|cookie| cookie.value().to_owned()).unwrap_or_default();
    let _ = socket.send(format!("hello {name}").into()).await;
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

```py
from app.origins import check_origin
from app.sessions import name_of
from fastapi import Depends, FastAPI, WebSocket

app = FastAPI()


@app.websocket("/socket", dependencies=[Depends(check_origin)])
async def socket(websocket: WebSocket) -> None:
    name = await name_of(websocket.cookies.get("session"))
    await websocket.accept()
    await websocket.send_text(f"hello {name}")
```

```rs
use axum::extract::ws::{WebSocket, WebSocketUpgrade};
use axum::http::{HeaderMap, StatusCode};
use axum::response::Response;
use axum_extra::extract::cookie::{Cookie, CookieJar};

pub async fn socket(
    headers: HeaderMap,
    jar: CookieJar,
    ws: WebSocketUpgrade,
    origins: Vec<String>,
) -> Result<Response, StatusCode> {
    let origin = headers.get("origin").and_then(|value| value.to_str().ok()).unwrap_or_default();
    if !origins.iter().any(|one| one == origin) {
        return Err(StatusCode::FORBIDDEN);
    }
    let session = jar.get("session").cloned();
    Ok(ws.on_upgrade(move |socket| greet(socket, session)))
}

async fn greet(mut socket: WebSocket, session: Option<Cookie<'static>>) {
    let name = session.map(|cookie| cookie.value().to_owned()).unwrap_or_default();
    let _ = socket.send(format!("hello {name}").into()).await;
}
```
