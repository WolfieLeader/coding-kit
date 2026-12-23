# connectvalidate

Check requests on a Connect server.

**Severity:** 🟠 High · **Stack:** Connect · **Runs:** Always

## Why

The `buf.validate` rules in a `.proto` file do nothing by themselves. Without an interceptor every handler gets its message unchecked.

## ❌ Bad

```go
import "connectrpc.com/connect/v2"

func newServer() *connect.Server {
	return connect.NewServer()
}
```

## ✅ Good

```go
import (
	"connectrpc.com/connect/v2"
	"connectrpc.com/validate"
)

func newServer() *connect.Server {
	return connect.NewServer(validate.NewServerInterceptor())
}
```

## Details

`connect.NewServer()` (connect-go v2) with no interceptors, in a package that never imports `connectrpc.com/validate` or `buf.build/go/protovalidate`: each handler gets its request message unchecked, and the `buf.validate` rules in the `.proto` files never run. Fix: `connect.NewServer(validate.NewServerInterceptor())`. A server with any interceptor is trusted, since a helper may validate.
