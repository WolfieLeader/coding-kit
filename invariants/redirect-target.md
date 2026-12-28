# A redirect stays on our site

A link to our own login page with `?next=https://evil.example` ends on another site, with our name on the way in. Redirect to a path of ours, or to one from a fixed list.

Checked by `safe-redirect` (TypeScript), `G710` (Go) and `request-url` (Blood).

> **No Python case:** its kit has no rule to compare yet.

> **No Rust case:** the Rust kit has no dedicated rule for this invariant yet.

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

```blood
namespace app

pub fn back(req: http.Request) -> http.Response {
    let to = req.header("x-next") ?? "/"
    http.Response.status(302).with_header("location", to) // bad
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

```blood
namespace app

fn is_local_path(path: str) -> bool { path.starts_with("/") && !path.starts_with("//") }

pub fn back(req: http.Request) -> http.Response {
    let next = req.header("x-next") ?? "/"
    if !is_local_path(next) { return http.Response.status(302).with_header("location", "/") }
    http.Response.status(302).with_header("location", next) // bad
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

```blood
namespace app

pub fn back() -> http.Response { http.Response.status(302).with_header("location", "/account") }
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

```blood
namespace app

pub fn back(req: http.Request) -> http.Response {
    let to = if (req.header("x-next") ?? "") == "orders" { "/orders" } else { "/" }
    http.Response.status(302).with_header("location", to)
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

```blood
namespace app

pub fn back(req: http.Request) -> http.Response {
    let to = req.header("x-next") ?? "/"
    let page = if to.starts_with("https://app.example.com/") { to } else { "/" }
    http.Response.status(302).with_header("location", page)
}
```
