# websocketorigin

Say which sites may open a WebSocket.

**Severity:** 🟠 High · **Stack:** WebSockets (coder/websocket) · **Runs:** Always

## Why

CORS doesn't cover WebSockets. Without the check any page can open one with your visitor's cookies.

## ❌ Bad

```go
import (
	"net/http"

	"github.com/coder/websocket"
)

func accept(w http.ResponseWriter, r *http.Request) (*websocket.Conn, error) {
	return websocket.Accept(w, r, &websocket.AcceptOptions{InsecureSkipVerify: true})
}
```

## ✅ Good

```go
import (
	"net/http"

	"github.com/coder/websocket"
)

func accept(w http.ResponseWriter, r *http.Request) (*websocket.Conn, error) {
	return websocket.Accept(w, r, &websocket.AcceptOptions{OriginPatterns: []string{"app.example.com"}})
}
```

## Details

`github.com/coder/websocket` (the kit's WebSocket pick) `AcceptOptions` with `InsecureSkipVerify: true` or an `OriginPatterns` entry `"*"`: any web page can open the socket with a visitor's cookies (cross-site WebSocket hijacking). A constant counts through a variable too. A value that the program reads or picks when it runs passes. Fix: list the allowed origins in `OriginPatterns`; a client with no `Origin` header is accepted by default.
