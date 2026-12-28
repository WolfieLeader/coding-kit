# A redirect stays on our site

A link to our own login page with `?next=https://evil.example` ends on another site, with our name on the way in. Redirect to a path of ours, or to one from a fixed list.

Checked by `safe-redirect` (TypeScript), `G710` (Go), `redirect-target` (Python), `request-url` (Blood) and `redirect-target` (Rust).

## Bad: the caller names the page

```ts
import { Hono } from "hono";

export const app = new Hono().get("/back", (c) => c.redirect(c.req.query("next") ?? "/")); // bad
```

```go
package back

import "net/http"

func back(w http.ResponseWriter, r *http.Request) {
	http.Redirect(w, r, r.FormValue("next"), http.StatusFound) // bad
}
```

```py
from fastapi import FastAPI
from fastapi.responses import RedirectResponse

app = FastAPI()


@app.get("/back")
def back(next: str = "/") -> RedirectResponse:
    return RedirectResponse(next)  # bad
```

```blood
namespace app

pub fn back(req: http.Request) -> http.Response {
    let to = req.header("x-next") ?? "/"
    http.Response.status(302).with_header("location", to) // bad
}
```

```rs
use axum::extract::Query;
use axum::response::Redirect;

pub struct Back {
    pub next: String,
}

pub async fn back(Query(q): Query<Back>) -> Redirect {
    Redirect::to(&q.next) // bad
}
```

## Bad: the check only looks for slashes

A browser reads `/\evil.example` as `//evil.example`, and drops the tab of `/<tab>/evil.example`.

```ts
import { Hono } from "hono";

const isLocalPath = (path: string): boolean => path.startsWith("/") && !path.startsWith("//");

export const app = new Hono().get("/back", (c) => {
  const next = c.req.query("next") ?? "/";
  if (!isLocalPath(next)) return c.redirect("/");
  return c.redirect(next); // bad
});
```

```go
package back

import (
	"net/http"
	"strings"
)

func isLocalPath(path string) bool {
	return strings.HasPrefix(path, "/") && !strings.HasPrefix(path, "//")
}

func back(w http.ResponseWriter, r *http.Request) {
	next := r.FormValue("next")
	if !isLocalPath(next) {
		next = "/"
	}
	http.Redirect(w, r, next, http.StatusFound) // bad
}
```

```py
from fastapi import FastAPI
from fastapi.responses import RedirectResponse

app = FastAPI()


def is_local_path(path: str) -> bool:
    return path.startswith("/") and not path.startswith("//")


@app.get("/back")
def back(next: str = "/") -> RedirectResponse:
    if not is_local_path(next):
        return RedirectResponse("/")
    return RedirectResponse(next)  # bad
```

```blood
namespace app

fn is_local_path(path: str) -> bool { path.starts_with("/") && !path.starts_with("//") }

pub fn back(req: http.Request) -> http.Response {
    let next = req.header("x-next") ?? "/"
    if !is_local_path(next) { return http.Response.status(302).with_header("location", "/") }
    http.Response.status(302).with_header("location", next) // bad
}
```

```rs
use axum::extract::Query;
use axum::response::Redirect;

pub struct Back {
    pub next: String,
}

fn is_local_path(path: &str) -> bool {
    path.starts_with('/') && !path.starts_with("//")
}

pub async fn back(Query(q): Query<Back>) -> Redirect {
    if !is_local_path(&q.next) {
        return Redirect::to("/");
    }
    Redirect::to(&q.next) // bad
}
```

## Good: a page of our own

```ts
import { Hono } from "hono";

export const app = new Hono().get("/back", (c) => c.redirect("/account"));
```

```go
package back

import "net/http"

func back(w http.ResponseWriter, r *http.Request) {
	http.Redirect(w, r, "/account", http.StatusFound)
}
```

```py
from fastapi import FastAPI
from fastapi.responses import RedirectResponse

app = FastAPI()


@app.get("/back")
def back() -> RedirectResponse:
    return RedirectResponse("/account")
```

```blood
namespace app

pub fn back() -> http.Response { http.Response.status(302).with_header("location", "/account") }
```

```rs
use axum::response::Redirect;

pub async fn back() -> Redirect {
    Redirect::to("/account")
}
```

## Look-alike: the caller picks from our own list

```ts
import { Hono } from "hono";

const PAGES: ReadonlyMap<string, string> = new Map([
  ["account", "/account"],
  ["orders", "/orders"],
]);

export const app = new Hono().get("/back", (c) => c.redirect(PAGES.get(c.req.query("next") ?? "") ?? "/"));
```

```go
package back

import "net/http"

func back(w http.ResponseWriter, r *http.Request) {
	next := "/"
	if r.FormValue("next") == "orders" {
		next = "/orders"
	}
	http.Redirect(w, r, next, http.StatusFound)
}
```

```py
from fastapi import FastAPI
from fastapi.responses import RedirectResponse

PAGES = {"account": "/account", "orders": "/orders"}

app = FastAPI()


@app.get("/back")
def back(next: str = "account") -> RedirectResponse:
    return RedirectResponse(PAGES.get(next, "/"))
```

```blood
namespace app

pub fn back(req: http.Request) -> http.Response {
    let to = if (req.header("x-next") ?? "") == "orders" { "/orders" } else { "/" }
    http.Response.status(302).with_header("location", to)
}
```

```rs
use axum::extract::Query;
use axum::response::Redirect;

pub struct Back {
    pub next: String,
}

pub async fn back(Query(q): Query<Back>) -> Redirect {
    let next = if q.next == "orders" { "/orders" } else { "/" };
    Redirect::to(next)
}
```

## Look-alike: an address that is checked to be ours

```ts
import { Hono } from "hono";

export const app = new Hono().get("/back", (c) => {
  const target = new URL(c.req.query("next") ?? "/", c.req.url);
  if (target.origin !== "https://app.example.com") return c.redirect("/");
  return c.redirect(target.href);
});
```

```go
package back

import (
	"net/http"
	"net/url"
)

func back(w http.ResponseWriter, r *http.Request) {
	target, err := url.Parse(r.FormValue("next"))
	if err != nil || target.Host != "app.example.com" {
		http.Redirect(w, r, "/", http.StatusFound)
		return
	}
	http.Redirect(w, r, "https://app.example.com"+target.EscapedPath(), http.StatusFound) // reported
}
```

> **Go differs:** gosec sees neither the check nor the fixed host in front.

```py
from urllib.parse import urljoin, urlsplit

from fastapi import FastAPI
from fastapi.responses import RedirectResponse

app = FastAPI()


@app.get("/back")
def back(next: str = "/") -> RedirectResponse:
    target = urljoin("https://app.example.com/", next)
    if urlsplit(target).netloc != "app.example.com":
        return RedirectResponse("/")
    return RedirectResponse(target)
```

```blood
namespace app

pub fn back(req: http.Request) -> http.Response {
    let to = req.header("x-next") ?? "/"
    let page = if to.starts_with("https://app.example.com/") { to } else { "/" }
    http.Response.status(302).with_header("location", page)
}
```

```rs
use axum::extract::Query;
use axum::response::Redirect;
use url::Url;

pub struct Back {
    pub next: String,
}

pub async fn back(Query(q): Query<Back>) -> Result<Redirect, String> {
    let target = Url::parse("https://app.example.com/")?.join(&q.next)?;
    if target.host_str() != Some("app.example.com") {
        return Ok(Redirect::to("/"));
    }
    Ok(Redirect::to(target.as_str()))
}
```
