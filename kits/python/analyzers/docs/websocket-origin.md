# websocket-origin

Check where a page came from before you accept its WebSocket.

**Severity:** 🟠 High · **Stack:** FastAPI, Starlette · **Runs:** Outside tests

## Why

CORS doesn't cover WebSockets. Without a check of `Origin`, any page can open one with your visitor's cookie, and read and write as them.

## ❌ Bad

```python
from fastapi import FastAPI, WebSocket

app = FastAPI()


@app.websocket("/chat")
async def chat(websocket: WebSocket, users) -> None:
    user = await users.find(websocket.cookies["session"])
    await websocket.accept()
    await websocket.send_text(user.name)
```

## ✅ Good

```python
from fastapi import FastAPI, WebSocket

ORIGINS = frozenset({"https://app.example.com"})

app = FastAPI()


@app.websocket("/chat")
async def chat(websocket: WebSocket, users) -> None:
    if websocket.headers.get("origin") not in ORIGINS:
        await websocket.close(1008)
        return
    user = await users.find(websocket.cookies["session"])
    await websocket.accept()
    await websocket.send_text(user.name)
```

Another site can't send a ticket that it doesn't have.

```python
from fastapi import FastAPI, WebSocket

app = FastAPI()


@app.websocket("/chat")
async def chat(websocket: WebSocket, tickets) -> None:
    user = await tickets.redeem(websocket.query_params["ticket"])
    await websocket.accept()
    await websocket.send_text(user.name)
```

## Details

A function that calls `accept()` on a WebSocket and signs the visitor in by a cookie: it reads `websocket.cookies`, the `Cookie` header, `websocket.session` or `websocket.user`, or takes a parameter such as `Depends(current_user)`.

It passes when the function compares the `Origin` header, or calls something that is named for it: `check_origin(websocket)`, also as a dependency of the route. A function of the same file is read, so one that always says yes doesn't count, and neither does a line that only logs the origin or asks if there is one. A middleware class of the same file that compares it counts for every socket. `CORSMiddleware` doesn't, because it never sees a WebSocket.
