# A shared cache never keeps one visitor's answer

A cache in front of the server looks at the address alone. With `Cache-Control: public`, the next visitor gets the first one's page.

Checked by `no-public-cache-with-cookie` (TypeScript), `sharedcache` (Go) and `shared-cache` (Blood).

> **No Python case:** its kit has no rule to compare yet.

> **No Rust case:** the Rust kit has no dedicated rule for this invariant yet.

## Bad: an answer from the session is public

```ts
import { Hono } from "hono";
import { getCookie } from "hono/cookie";

import { nameOf } from "./sessions.ts";

export const app = new Hono().get("/me", async (c) => {
  const name = await nameOf(getCookie(c, "session"));
  c.header("cache-control", "public, max-age=300"); // bad
  return c.json({ name });
});
```

```go
package me

import "net/http"

func me(w http.ResponseWriter, r *http.Request) {
	session, err := r.Cookie("session")
	if err != nil {
		w.WriteHeader(http.StatusUnauthorized)
		return
	}
	w.Header().Set("Cache-Control", "public, max-age=300") // bad
	w.Header().Set("X-User", session.Value)
}
```

```blood
namespace app

pub fn me(req: http.Request) -> http.Response {
    let session = http.Cookie.get(req.header("cookie") ?? "", "session") ?? ""
    http.Response.ok(session).with_header("cache-control", "public, max-age=300") // bad
}
```

## Good: it is private

```ts
import { Hono } from "hono";
import { getCookie } from "hono/cookie";

import { nameOf } from "./sessions.ts";

export const app = new Hono().get("/me", async (c) => {
  const name = await nameOf(getCookie(c, "session"));
  c.header("cache-control", "private, no-store");
  return c.json({ name });
});
```

```go
package me

import "net/http"

func me(w http.ResponseWriter, r *http.Request) {
	session, err := r.Cookie("session")
	if err != nil {
		w.WriteHeader(http.StatusUnauthorized)
		return
	}
	w.Header().Set("Cache-Control", "private, no-store")
	w.Header().Set("X-User", session.Value)
}
```

```blood
namespace app

pub fn me(req: http.Request) -> http.Response {
    let session = http.Cookie.get(req.header("cookie") ?? "", "session") ?? ""
    http.Response.ok(session).with_header("cache-control", "private, no-store")
}
```

## Look-alike: the same file for everyone

```ts
import { Hono } from "hono";

export const app = new Hono().get("/logo.svg", (c) => {
  c.header("cache-control", "public, max-age=31536000, immutable");
  return c.body("<svg/>");
});
```

```go
package me

import "net/http"

func logo(w http.ResponseWriter, _ *http.Request) {
	w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
	w.WriteHeader(http.StatusNoContent)
}
```

```blood
namespace app

pub fn logo() -> http.Response {
    http.Response.no_content().with_header("cache-control", "public, max-age=31536000, immutable")
}
```

## Bad: a CDN keeps the session

```ts
import { Hono } from "hono";
import { getCookie } from "hono/cookie";

import { nameOf } from "./sessions.ts";

export const app = new Hono().get("/me", async (c) => {
  const name = await nameOf(getCookie(c, "session"));
  c.header("cdn-cache-control", "max-age=300"); // bad
  return c.json({ name });
});
```

```go
package me

import "net/http"

func me(w http.ResponseWriter, r *http.Request) {
	session, err := r.Cookie("session")
	if err != nil {
		w.WriteHeader(http.StatusUnauthorized)
		return
	}
	w.Header().Set("CDN-Cache-Control", "max-age=300") // bad
	w.Header().Set("X-User", session.Value)
}
```

```blood
namespace app

pub fn me(req: http.Request) -> http.Response {
    let session = http.Cookie.get(req.header("cookie") ?? "", "session") ?? ""
    http.Response.ok(session).with_header("cdn-cache-control", "max-age=300") // bad
}
```

## Bad: a CDN keeps the session by `s-maxage`

```ts
import { Hono } from "hono";
import { getCookie } from "hono/cookie";

import { nameOf } from "./sessions.ts";

export const app = new Hono().get("/me", async (c) => {
  const name = await nameOf(getCookie(c, "session"));
  c.header("cdn-cache-control", "s-maxage=300"); // bad
  return c.json({ name });
});
```

```go
package me

import "net/http"

func me(w http.ResponseWriter, r *http.Request) {
	session, err := r.Cookie("session")
	if err != nil {
		w.WriteHeader(http.StatusUnauthorized)
		return
	}
	w.Header().Set("CDN-Cache-Control", "s-maxage=300") // bad
	w.Header().Set("X-User", session.Value)
}
```

```blood
namespace app

pub fn me(req: http.Request) -> http.Response {
    let session = http.Cookie.get(req.header("cookie") ?? "", "session") ?? ""
    http.Response.ok(session).with_header("cdn-cache-control", "s-maxage=300") // bad
}
```

## Bad: a CDN keeps the session by `public`

```ts
import { Hono } from "hono";
import { getCookie } from "hono/cookie";

import { nameOf } from "./sessions.ts";

export const app = new Hono().get("/me", async (c) => {
  const name = await nameOf(getCookie(c, "session"));
  c.header("cdn-cache-control", "public"); // bad
  return c.json({ name });
});
```

```go
package me

import "net/http"

func me(w http.ResponseWriter, r *http.Request) {
	session, err := r.Cookie("session")
	if err != nil {
		w.WriteHeader(http.StatusUnauthorized)
		return
	}
	w.Header().Set("CDN-Cache-Control", "public") // bad
	w.Header().Set("X-User", session.Value)
}
```

```blood
namespace app

pub fn me(req: http.Request) -> http.Response {
    let session = http.Cookie.get(req.header("cookie") ?? "", "session") ?? ""
    http.Response.ok(session).with_header("cdn-cache-control", "public") // bad
}
```

## Bad: the code works out how long a shared cache keeps it

```ts
import { Hono } from "hono";
import { getCookie } from "hono/cookie";

import { nameOf } from "./sessions.ts";

export const appWith = (ttl: number) =>
  new Hono().get("/me", async (c) => {
    const name = await nameOf(getCookie(c, "session"));
    c.header("cache-control", `s-maxage=${ttl}`); // bad
    return c.json({ name });
  });
```

```go
package me

import (
	"fmt"
	"net/http"
)

func me(w http.ResponseWriter, r *http.Request, ttl int) {
	session, err := r.Cookie("session")
	if err != nil {
		w.WriteHeader(http.StatusUnauthorized)
		return
	}
	w.Header().Set("Cache-Control", fmt.Sprintf("s-maxage=%d", ttl)) // bad
	w.Header().Set("X-User", session.Value)
}
```

```blood
namespace app

pub fn me(req: http.Request, ttl: u64) -> http.Response {
    let session = http.Cookie.get(req.header("cookie") ?? "", "session") ?? ""
    http.Response.ok(session).with_header("cache-control", "s-maxage=$ttl") // bad
}
```

## Good: a shared cache gets zero seconds

```ts
import { Hono } from "hono";
import { getCookie } from "hono/cookie";

import { nameOf } from "./sessions.ts";

export const app = new Hono().get("/me", async (c) => {
  const name = await nameOf(getCookie(c, "session"));
  c.header("cache-control", "private, s-maxage=0");
  return c.json({ name });
});
```

```go
package me

import "net/http"

func me(w http.ResponseWriter, r *http.Request) {
	session, err := r.Cookie("session")
	if err != nil {
		w.WriteHeader(http.StatusUnauthorized)
		return
	}
	w.Header().Set("Cache-Control", "private, s-maxage=0")
	w.Header().Set("X-User", session.Value)
}
```

```blood
namespace app

pub fn me(req: http.Request) -> http.Response {
    let session = http.Cookie.get(req.header("cookie") ?? "", "session") ?? ""
    http.Response.ok(session).with_header("cache-control", "private, s-maxage=0")
}
```
