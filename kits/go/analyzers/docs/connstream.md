# connstream

Read a raw connection only up to a limit.

**Severity:** 🟠 High · **Stack:** Networking · **Runs:** Always

## Why

The other side decides how much a decoder on a `net.Conn` keeps in memory, so one client can use it all.

## ❌ Bad

```go
import (
	"encoding/json"
	"net"
)

func read(conn net.Conn) (map[string]any, error) {
	var message map[string]any
	err := json.NewDecoder(conn).Decode(&message)

	return message, err
}
```

## ✅ Good

```go
import (
	"encoding/json"
	"io"
	"net"
)

const maxMessage = 1 << 20

func read(conn net.Conn) (map[string]any, error) {
	var message map[string]any
	err := json.NewDecoder(io.LimitReader(conn, maxMessage)).Decode(&message)

	return message, err
}
```

## Details

`json`, `jsontext`, `gob` or `xml` decoders and `io.ReadAll` reading straight from a `net.Conn` (or `bufio.NewReader` of one): the peer decides how much is buffered. Fix: a length-prefixed frame capped at a maximum, or `io.LimitReader` for one message per connection.
