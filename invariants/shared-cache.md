# A shared cache never keeps one visitor's answer

A cache in front of the server looks at the address alone. With `Cache-Control: public`, the next visitor gets the first one's page.

Checked by `no-public-cache-with-cookie` (TypeScript), `sharedcache` (Go), `shared-cache` (Python), `shared-cache` (Blood) and `shared-cache` (Rust).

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

```py
from app.sessions import name_of
from fastapi import FastAPI, Request, Response

app = FastAPI()


@app.get("/me")
async def me(request: Request, response: Response) -> dict[str, str]:
    name = await name_of(request.cookies.get("session"))
    response.headers["Cache-Control"] = "public, max-age=300"  # bad
    return {"name": name}
```

```blood
namespace app

pub fn me(req: http.Request) -> http.Response {
    let session = http.Cookie.get(req.header("cookie") ?? "", "session") ?? ""
    http.Response.ok(session).with_header("cache-control", "public, max-age=300") // bad
}
```

```rs
use axum::response::IntoResponse;
use axum_extra::extract::cookie::CookieJar;

pub async fn me(jar: CookieJar) -> impl IntoResponse {
    let name = jar.get("session").map(ToString::to_string).unwrap_or_default();
    ([("cache-control", "public, max-age=300")], name) // bad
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

```py
from app.sessions import name_of
from fastapi import FastAPI, Request, Response

app = FastAPI()


@app.get("/me")
async def me(request: Request, response: Response) -> dict[str, str]:
    name = await name_of(request.cookies.get("session"))
    response.headers["Cache-Control"] = "private, no-store"
    return {"name": name}
```

```blood
namespace app

pub fn me(req: http.Request) -> http.Response {
    let session = http.Cookie.get(req.header("cookie") ?? "", "session") ?? ""
    http.Response.ok(session).with_header("cache-control", "private, no-store")
}
```

```rs
use axum::response::IntoResponse;
use axum_extra::extract::cookie::CookieJar;

pub async fn me(jar: CookieJar) -> impl IntoResponse {
    let name = jar.get("session").map(ToString::to_string).unwrap_or_default();
    ([("cache-control", "private, no-store")], name)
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

```py
from fastapi import FastAPI, Response

app = FastAPI()


@app.get("/logo.svg")
async def logo() -> Response:
    return Response("<svg/>", headers={"Cache-Control": "public, max-age=31536000, immutable"})
```

```blood
namespace app

pub fn logo() -> http.Response {
    http.Response.no_content().with_header("cache-control", "public, max-age=31536000, immutable")
}
```

```rs
use axum::response::IntoResponse;

pub async fn logo() -> impl IntoResponse {
    ([("cache-control", "public, max-age=31536000, immutable")], "<svg/>")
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

```py
from app.sessions import name_of
from fastapi import FastAPI, Request, Response

app = FastAPI()


@app.get("/me")
async def me(request: Request, response: Response) -> dict[str, str]:
    name = await name_of(request.cookies.get("session"))
    response.headers["CDN-Cache-Control"] = "max-age=300"  # bad
    return {"name": name}
```

```blood
namespace app

pub fn me(req: http.Request) -> http.Response {
    let session = http.Cookie.get(req.header("cookie") ?? "", "session") ?? ""
    http.Response.ok(session).with_header("cdn-cache-control", "max-age=300") // bad
}
```

```rs
use axum::response::IntoResponse;
use axum_extra::extract::cookie::CookieJar;

pub async fn me(jar: CookieJar) -> impl IntoResponse {
    let name = jar.get("session").map(ToString::to_string).unwrap_or_default();
    ([("cdn-cache-control", "max-age=300")], name) // bad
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

```py
from app.sessions import name_of
from fastapi import FastAPI, Request, Response

app = FastAPI()


@app.get("/me")
async def me(request: Request, response: Response) -> dict[str, str]:
    name = await name_of(request.cookies.get("session"))
    response.headers["CDN-Cache-Control"] = "s-maxage=300"  # bad
    return {"name": name}
```

```blood
namespace app

pub fn me(req: http.Request) -> http.Response {
    let session = http.Cookie.get(req.header("cookie") ?? "", "session") ?? ""
    http.Response.ok(session).with_header("cdn-cache-control", "s-maxage=300") // bad
}
```

```rs
use axum::response::IntoResponse;
use axum_extra::extract::cookie::CookieJar;

pub async fn me(jar: CookieJar) -> impl IntoResponse {
    let name = jar.get("session").map(ToString::to_string).unwrap_or_default();
    ([("cdn-cache-control", "s-maxage=300")], name) // bad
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

```py
from app.sessions import name_of
from fastapi import FastAPI, Request, Response

app = FastAPI()


@app.get("/me")
async def me(request: Request, response: Response) -> dict[str, str]:
    name = await name_of(request.cookies.get("session"))
    response.headers["CDN-Cache-Control"] = "public"  # bad
    return {"name": name}
```

```blood
namespace app

pub fn me(req: http.Request) -> http.Response {
    let session = http.Cookie.get(req.header("cookie") ?? "", "session") ?? ""
    http.Response.ok(session).with_header("cdn-cache-control", "public") // bad
}
```

```rs
use axum::response::IntoResponse;
use axum_extra::extract::cookie::CookieJar;

pub async fn me(jar: CookieJar) -> impl IntoResponse {
    let name = jar.get("session").map(ToString::to_string).unwrap_or_default();
    ([("cdn-cache-control", "public")], name) // bad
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

```py
from app.sessions import name_of
from fastapi import FastAPI, Request, Response

app = FastAPI()


@app.get("/me")
async def me(request: Request, response: Response, ttl: int) -> dict[str, str]:
    name = await name_of(request.cookies.get("session"))
    response.headers["Cache-Control"] = f"s-maxage={ttl}"  # bad
    return {"name": name}
```

```blood
namespace app

pub fn me(req: http.Request, ttl: u64) -> http.Response {
    let session = http.Cookie.get(req.header("cookie") ?? "", "session") ?? ""
    http.Response.ok(session).with_header("cache-control", "s-maxage=$ttl") // bad
}
```

```rs
use axum::response::IntoResponse;
use axum_extra::extract::cookie::CookieJar;

pub async fn me(jar: CookieJar, ttl: u64) -> impl IntoResponse {
    let name = jar.get("session").map(ToString::to_string).unwrap_or_default();
    ([("cache-control", format!("s-maxage={ttl}"))], name) // bad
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

```py
from app.sessions import name_of
from fastapi import FastAPI, Request, Response

app = FastAPI()


@app.get("/me")
async def me(request: Request, response: Response) -> dict[str, str]:
    name = await name_of(request.cookies.get("session"))
    response.headers["Cache-Control"] = "private, s-maxage=0"
    return {"name": name}
```

```blood
namespace app

pub fn me(req: http.Request) -> http.Response {
    let session = http.Cookie.get(req.header("cookie") ?? "", "session") ?? ""
    http.Response.ok(session).with_header("cache-control", "private, s-maxage=0")
}
```

```rs
use axum::response::IntoResponse;
use axum_extra::extract::cookie::CookieJar;

pub async fn me(jar: CookieJar) -> impl IntoResponse {
    let name = jar.get("session").map(ToString::to_string).unwrap_or_default();
    ([("cache-control", "private, s-maxage=0")], name)
}
```
