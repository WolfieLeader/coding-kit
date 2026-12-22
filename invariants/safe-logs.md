# A log line holds no secret

Logs are copied, kept and read by more people than the database. A request's headers, a token or a URL's query puts a working credential in them.

Checked by `structured-logs` (TypeScript) and `slogsafe` (Go).

## Bad: all of a request's headers

```ts
import { logger } from "./logger.ts";

export const seen = (req: Request) => logger.info({ headers: req.headers }, "request"); // bad
```

```go
package server

import (
	"log/slog"
	"net/http"
)

func seen(r *http.Request) {
	slog.Info("request", "headers", r.Header) // bad
}
```

## Bad: a field named for a secret

```ts
import { logger } from "./logger.ts";

export const login = (password: string) => logger.info({ password }, "login"); // bad
```

```go
package server

import "log/slog"

func login(password string) {
	slog.Info("login", "password", password) // bad
}
```

## Bad: a URL with its query

```ts
import { logger } from "./logger.ts";

export const seen = (req: Request) => logger.info({ url: req.url }, "request"); // bad
```

```go
package server

import (
	"log/slog"
	"net/http"
)

func seen(r *http.Request) {
	slog.Info("request", "url", r.URL.String()) // bad
}
```

## Good: the fields a reader needs

```ts
import { logger } from "./logger.ts";

export const seen = (req: Request, status: number) => logger.info({ method: req.method, status }, "request");
```

```go
package server

import (
	"log/slog"
	"net/http"
)

func seen(r *http.Request, status int) {
	slog.Info("request", "method", r.Method, "status", status)
}
```

## Look-alike: the path without its query

```ts
import { logger } from "./logger.ts";

export const seen = (req: Request) => logger.info({ path: new URL(req.url).pathname }, "request");
```

```go
package server

import (
	"log/slog"
	"net/http"
)

func seen(r *http.Request) {
	slog.Info("request", "path", r.URL.Path)
}
```

## Look-alike: a secret that is masked first

```ts
import { logger } from "./logger.ts";
import { hashToken } from "./tokens.ts";

export const login = () => logger.info({ password: "[redacted]" }, "login");
export const use = (token: string) => logger.info({ token: hashToken(token) }, "used");
```

```go
package server

import "log/slog"

func login() {
	slog.Info("login", "password", "[redacted]")
}

func hashToken(token string) string { return token[:0] }

func use(token string) {
	slog.Info("used", "token", hashToken(token))
}
```

## Look-alike: a count of tokens

```ts
import { logger } from "./logger.ts";

export const used = (tokens: number) => logger.info({ tokens, maxTokens: 4096 }, "completion");
```

```go
package server

import "log/slog"

func used(tokens int) {
	slog.Info("completion", "tokens", tokens, "maxTokens", 4096)
}
```
