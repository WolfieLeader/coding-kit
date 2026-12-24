# A log line holds no secret

Logs are copied, kept and read by more people than the database. A request's headers, a token or a URL's query puts a working credential in them.

Checked by `structured-logs` or `no-sensitive-output` (TypeScript) and `slogsafe` (Go).

> **No Blood case:** `secret-type` refuses a secret that is plain text, and a `std.Redacted` one prints as `<REDACTED>`.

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

## Bad: the headers through another call

```ts
import { Hono } from "hono";
import { logger } from "./logger.ts";

export const app = new Hono().use(async (c, next) => {
  logger.info({ headers: c.req.header() }, "request"); // bad
  logger.info({ headers: Object.fromEntries(c.req.raw.headers) }, "request"); // bad
  await next();
});
```

```go
package server

import (
	"log/slog"
	"net/http"
)

func seen(r *http.Request) {
	slog.Info("request", slog.Any("headers", r.Header.Clone())) // bad
}
```

## Bad: a list of whole accounts

> **No TypeScript case:** the linter reads one file without its types, so it can't know what is in a list.

```go
package server

import "log/slog"

type Account struct{ Name, Password string }

func listed(accounts []Account, byID map[string]*Account) {
	slog.Info("listed", "accounts", accounts) // bad
	slog.Info("listed", "accounts", byID)     // bad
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

## Bad: a longer name for the same secret

```ts
import { logger } from "./logger.ts";

export function use(value: string): void {
  logger.info({ auth_token: value }, "used"); // bad
  logger.info({ userPassword: value }, "used"); // bad
  logger.info({ "x-api-key": value }, "used"); // bad
}
```

```go
package server

import "log/slog"

func use(value string) {
	slog.Info("used", "auth_token", value)   // bad
	slog.Info("used", "userPassword", value) // bad
	slog.Info("used", "x-api-key", value)    // bad
}
```

## Bad: a helper that uncovers the secret

```ts
import { logger } from "./logger.ts";
import { hashMap, unmask } from "./tokens.ts";

export function use(token: string): void {
  logger.info({ token: unmask(token) }, "used"); // bad
  logger.info({ token: hashMap.get("token") }, "used"); // bad
}
```

```go
package server

import "log/slog"

type store map[string]string

func (s store) get(key string) string { return s[key] }

func unmask(token string) string { return token }

func use(token string, hashMap store) {
	slog.Info("used", "token", unmask(token))        // bad
	slog.Info("used", "token", hashMap.get("token")) // bad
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

## Look-alike: tokens that open nothing

```ts
import { logger } from "./logger.ts";

export const used = (tokens: number) => logger.info({ tokens, maxTokens: 4096 }, "completion");
export const next = (cursor: string) => logger.info({ next_page_token: cursor }, "page");
```

```go
package server

import "log/slog"

func used(tokens int) {
	slog.Info("completion", "tokens", tokens, "maxTokens", 4096)
}

func next(cursor string) {
	slog.Info("page", "next_page_token", cursor)
}
```

## Look-alike: the name of a secret

```ts
import { logger } from "./logger.ts";

type Secret = { readonly name: string; readonly value: string };

export const rotated = (secret: Secret) => logger.info({ secret: secret.name }, "rotated");
```

```go
package server

import "log/slog"

type Secret struct{ Name, Value string }

func rotated(secret Secret) {
	slog.Info("rotated", "secret", secret.Name)
}
```
