# An RPC server checks each message against its schema

The `buf.validate` rules in a `.proto` file run only when something calls protovalidate. Without it, Connect hands the message to the handler as it arrived.

Checked by `require-server-input-validation` (TypeScript) and `connectvalidate` (Go).

> **No Python case:** its kit picks no RPC package.

> **No Blood case:** it has no RPC package. `req.json<T>()` refuses a body that is not a `T`.

> **No Rust case:** the Rust kit has no dedicated rule for this invariant yet.

## Bad: a server with no validation

```ts
import { connectNodeAdapter } from "@connectrpc/connect-node";
import { routes } from "./routes.ts";

export const handler = connectNodeAdapter({ routes, readMaxBytes: 1_048_576 }); // bad
```

```go
package server

import "connectrpc.com/connect/v2"

func server() *connect.Server {
	return connect.NewServer() // bad
}
```

## Good: the validation interceptor

```ts
import { connectNodeAdapter } from "@connectrpc/connect-node";
import { createValidateInterceptor } from "@connectrpc/validate";
import { routes } from "./routes.ts";

export const handler = connectNodeAdapter({
  routes,
  readMaxBytes: 1_048_576,
  interceptors: [createValidateInterceptor()],
});
```

```go
package server

import (
	"connectrpc.com/connect/v2"
	"connectrpc.com/validate"
)

func server() *connect.Server {
	return connect.NewServer(validate.NewServerInterceptor())
}
```

## Look-alike: interceptors from a helper

```ts
import { connectNodeAdapter } from "@connectrpc/connect-node";
import { interceptors } from "./interceptors.ts";
import { routes } from "./routes.ts";

export const handler = connectNodeAdapter({ routes, readMaxBytes: 1_048_576, interceptors });
```

```go
package server

import "connectrpc.com/connect/v2"

func server(interceptors ...connect.ServerInterceptor) *connect.Server {
	return connect.NewServer(interceptors...)
}
```
