# A log line holds no secret

Logs are copied, kept and read by more people than the database. A request's headers, a token or a URL's query puts a working credential in them.

Checked by `structured-logs` or `no-sensitive-output` (TypeScript), `slogsafe` (Go) and `secret-type` (Blood).

Blood starts from the other end. A secret is a `std.Redacted`, which prints as `<REDACTED>` under any name, so `secret-type` reports one that is plain text, and the call that uncovers it for the log.

> **No Python case:** its kit has no rule to compare yet.

> **No Rust case:** the Rust kit has no dedicated rule for this invariant yet.

## Bad: all of a request's headers

> **No Blood case:** `http.Request` gives one header at a time, by its name, and no list of them.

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

> **No Blood case:** `http.Request` gives one header at a time, by its name, and no list of them.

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

```blood
namespace app

@derive(std.Show)
pub struct Account {
    pub name: str,
    pub password: str, // bad
}

pub fn listed(accounts: [Account]) needs { std.Log } { for account in accounts { std.Log.info("listed $account") } }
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

```blood
namespace app

pub fn log_in(password: std.Redacted<str>) needs { std.Log } {
    std.Log.info("login", [.Str("password", password.expose())]) // bad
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

```blood
namespace app

pub fn sign_up(user_password: str) needs { std.Log } { std.Log.info("used $user_password") } // bad

pub fn connect(stripe_api_key: str) needs { std.Log } { std.Log.info("used $stripe_api_key") } // bad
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

```blood
namespace app

pub fn connect(token: std.Redacted<str>) needs { std.Log } {
    std.Log.info("used ${token.expose()}") // bad
    let text = token.expose()
    std.Log.info("used", [.Str("token", text)]) // bad
}
```

## Bad: a URL with its query

> **Blood differs:** `secret-type` goes by the name of a value and by `expose()`, and knows no URL.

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

```blood
namespace app

pub fn seen(req: http.Request) needs { std.Log } {
    std.Log.info("request", [.Str("url", http.target(req.rx.view_of(), req.head()))]) // bad
}
```

## Bad: the token of the caller

```ts
import { Hono } from "hono";
import { logger } from "./logger.ts";

export const app = new Hono().use(async (c, next) => {
  logger.info({ authorization: c.req.header("Authorization") }, "request"); // bad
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
	slog.Info("request", "authorization", r.Header.Get("Authorization")) // bad
}
```

```blood
namespace app

pub fn seen(req: http.Request) needs { std.Log } {
    if req.bearer() is .Some(given) { std.Log.info("request", [.Str("authorization", given)]) } // bad
}
```

## Bad: a session cookie

```ts
import { Hono } from "hono";
import { getCookie } from "hono/cookie";
import { logger } from "./logger.ts";

export const app = new Hono().use(async (c, next) => {
  logger.info({ cookie: getCookie(c, "session") }, "request"); // bad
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
	session, err := r.Cookie("session")
	if err != nil {
		return
	}
	slog.Info("request", "session", session) // bad
	slog.Info("request", "all", r.Cookies()) // bad
}
```

```blood
namespace app

pub fn seen(req: http.Request) needs { std.Log } {
    if req.header("cookie") is .Some(given) { std.Log.info("request", [.Str("cookie", given)]) } // bad
}
```

## Bad: the whole body of a request

```ts
import { Hono } from "hono";
import { logger } from "./logger.ts";

export const app = new Hono().post("/orders", async (c) => {
  logger.info({ body: await c.req.json() }, "request"); // bad
  const order = await c.req.json();
  logger.info({ order }, "request"); // bad
  logger.info({ order: c.req.valid("json") }, "request"); // bad
  return c.body(null, 204);
});
```

```go
package server

import (
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
)

func ordered(w http.ResponseWriter, r *http.Request) {
	body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 1<<20))
	if err != nil {
		return
	}
	slog.Info("request", "body", string(body)) // bad
	var order map[string]any
	if err := json.Unmarshal(body, &order); err != nil {
		return
	}
	slog.Info("request", "order", order) // bad
}
```

```blood
namespace app

pub fn ordered(req: http.Request) needs { std.Log } {
    std.Log.info("request", [.Str("body", std.bytes.to_str(req.body_bytes()) ?? "")]) // bad
}
```

## Bad: the token of the caller under a plain name

```ts
import { Hono } from "hono";
import { logger } from "./logger.ts";

export const app = new Hono().use(async (c, next) => {
  logger.info({ from: c.req.header("authorization") }, "request"); // bad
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
	slog.Info("request", "from", r.Header.Get("Authorization")) // bad
}
```

```blood
namespace app

pub fn seen(req: http.Request) needs { std.Log } {
    std.Log.info("request", [.Str("from", req.header("authorization") ?? "")]) // bad
}
```

## Bad: a one-time code

```ts
import { logger } from "./logger.ts";

export const sent = (otpCode: string) => logger.info({ otpCode }, "sent"); // bad
```

```go
package server

import "log/slog"

func sent(otpCode string) {
	slog.Info("sent", "otp_code", otpCode) // bad
}
```

```blood
namespace app

pub fn sent(otp_code: str) needs { std.Log } { std.Log.info("sent $otp_code") } // bad
```

## Bad: a private key as PEM

```ts
import { logger } from "./logger.ts";

export const loaded = (signingKeyPem: string) => logger.info({ signingKeyPem }, "loaded"); // bad
```

```go
package server

import "log/slog"

func loaded(signingKeyPEM string) {
	slog.Info("loaded", "signing_key_pem", signingKeyPEM) // bad
}
```

```blood
namespace app

pub fn loaded(signing_key_pem: str) needs { std.Log } { std.Log.info("loaded $signing_key_pem") } // bad
```

## Bad: a secret under another name

```ts
import { logger } from "./logger.ts";

export function login(password: string): void {
  logger.info({ value: password }, "login"); // bad
  const text = password;
  logger.info({ value: text }, "login"); // bad
}
```

```go
package server

import "log/slog"

func login(password string) {
	slog.Info("login", "value", password) // bad
	text := password
	slog.Info("login", "value", text) // bad
}
```

```blood
namespace app

pub fn log_in(password: std.Redacted<str>) needs { std.Log } {
    let text = password.expose()
    std.Log.info("login", [.Str("value", text)]) // bad
}
```

## Bad: the hash of a password

```ts
import { logger } from "./logger.ts";

export const found = (passwordHash: string) => logger.info({ password_hash: passwordHash }, "found"); // bad
```

```go
package server

import "log/slog"

func found(passwordHash string) {
	slog.Info("found", "password_hash", passwordHash) // bad
}
```

```blood
namespace app

pub fn found(password_hash: std.Redacted<str>) needs { std.Log } {
    std.Log.info("found", [.Str("password_hash", password_hash.expose())]) // bad
}
```

## Bad: the whole environment

> **Blood differs:** `secret-type` doesn't know that the environment holds secrets.

```ts
import { logger } from "./logger.ts";

export const started = () => logger.info({ env: process.env }, "started"); // bad
```

```go
package server

import (
	"log/slog"
	"os"
)

func started() {
	slog.Info("started", "env", os.Environ()) // bad
}
```

```blood
namespace app

pub fn started() needs { std.Log, std.sys.Env } {
    for (name, value) in std.sys.Env.vars() { std.Log.info("$name=$value") } // bad
}
```

## Bad: a type that hides its secret from print only

`slog.NewJSONHandler` writes the fields of a struct and never calls its `String()`.

> **No TypeScript case:** the linter reads one file without its types, so it can't know what a value holds.

> **No Blood case:** the log takes text and numbers, so `std.Show`, which prints a value, is all that it can use.

```go
package server

import "log/slog"

type Account struct{ Name, Password string }

func (a Account) String() string { return a.Name }

func login(account Account) {
	slog.Info("login", "account", account) // bad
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

```blood
namespace app

pub fn seen(req: http.Request, status: i64) needs { std.Log } {
    std.Log.info("request", [.Str("path", http.path(req.rx.view_of(), req.head())), .Int("status", status)])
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

```blood
namespace app

pub fn seen(req: http.Request) needs { std.Log } {
    std.Log.info("request", [.Str("path", http.path(req.rx.view_of(), req.head()))])
}
```

## Look-alike: one field of the body

```ts
import { Hono } from "hono";
import { logger } from "./logger.ts";

export const app = new Hono().post("/orders", async (c) => {
  const { itemId } = await c.req.json();
  logger.info({ itemId }, "ordered");
  return c.body(null, 204);
});
```

```go
package server

import (
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
)

func ordered(w http.ResponseWriter, r *http.Request) {
	body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 1<<20))
	if err != nil {
		return
	}
	var order struct{ ItemID string }
	if err := json.Unmarshal(body, &order); err != nil {
		return
	}
	slog.Info("ordered", "item_id", order.ItemID, "bytes", len(body))
}
```

```blood
namespace app

pub fn ordered(req: http.Request) needs { std.Log } {
    std.Log.info("ordered", [.Uint("bytes", req.body_bytes().len())])
}
```

## Look-alike: a header, a code and a certificate that open nothing

```ts
import { Hono } from "hono";
import { logger } from "./logger.ts";

export const app = new Hono().use(async (c, next) => {
  logger.info({ type: c.req.header("content-type") }, "request");
  await next();
});
export const loaded = (certPem: string, statusCode: number) => logger.info({ certPem, statusCode }, "loaded");
```

```go
package server

import (
	"log/slog"
	"net/http"
)

func seen(r *http.Request, certPEM, statusCode string) {
	slog.Info("request", "type", r.Header.Get("Content-Type"), "cert_pem", certPEM, "status_code", statusCode)
}
```

```blood
namespace app

pub fn seen(req: http.Request, cert_pem: str, status_code: str) needs { std.Log } {
    std.Log.info("request $status_code $cert_pem", [.Str("type", req.header("content-type") ?? "")])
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

```blood
namespace app

pub fn log_in(password: std.Redacted<str>) needs { std.Log } { std.Log.info("login $password") }

pub fn connect(token: std.Redacted<str>) needs { std.Log } {
    std.Log.info("used", [.Str("token", hash_token(token.expose()))])
}

priv fn hash_token(token: str) -> str { "${token.len()} letters" }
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

```blood
namespace app

pub fn used(tokens: i64) needs { std.Log } {
    std.Log.info("completion", [.Int("tokens", tokens), .Int("max_tokens", 4096)])
}

pub fn next(next_page_token: str) needs { std.Log } { std.Log.info("page $next_page_token") }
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

```blood
namespace app

pub struct Secret {
    pub name: str,
    pub value: std.Redacted<str>,
}

pub fn rotated(secret: Secret) needs { std.Log } { std.Log.info("rotated", [.Str("secret", secret.name)]) }
```

## Look-alike: a type that masks itself for the log

> **No TypeScript case:** the linter reads one file without its types, so it can't know what a value holds.

```go
package server

import "log/slog"

type Account struct{ Name, Password string }

func (a Account) LogValue() slog.Value { return slog.StringValue(a.Name) }

func login(account Account) {
	slog.Info("login", "account", account)
}
```

```blood
namespace app

@derive(std.Show)
pub struct Account {
    pub name: str,
    pub password: std.Redacted<str>,
}

pub fn log_in(account: Account) needs { std.Log } { std.Log.info("login $account") }
```
