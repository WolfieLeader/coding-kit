# A value never becomes markup

A value pasted into a page is read as HTML, so a name that holds a `<script>` runs in every visitor's browser. Use what escapes each value by itself.

Checked by `no-raw-html-answer` (TypeScript), `G203` or `G705` (Go) and `blood check` or `raw-html` (Blood).

> **No Python case:** `S701` and `S704` report templates without escaping and `Markup`, and their cases are only in the kit's own tests yet.

> **No Rust case:** the Rust kit has no dedicated rule for this invariant yet.

## Bad: a value pasted into the page

```ts
import { Hono } from "hono";

export const app = new Hono().get("/hello", (c) => c.html(`<p>${c.req.query("name") ?? ""}</p>`)); // bad
```

```go
package page

import (
	"fmt"
	"net/http"
)

func hello(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "text/html")
	if _, err := fmt.Fprintf(w, "<p>%s</p>", r.FormValue("name")); err != nil { // bad
		return
	}
}
```

```blood
namespace app

pub fn hello(req: http.Request) -> http.Response {
    let name = req.param(0) ?? ""
    http.Response.html(200, "<p>$name</p>") // bad
}
```

## Bad: the way around the escaping

```ts
import { Hono } from "hono";
import { html, raw } from "hono/html";

export const app = new Hono().get("/hello", (c) => c.html(html`<p>${raw(c.req.query("name") ?? "")}</p>`)); // bad
```

```go
package page

import (
	"html/template"
	"net/http"
)

func hello(w http.ResponseWriter, r *http.Request, page *template.Template) {
	if err := page.Execute(w, template.HTML(r.FormValue("name"))); err != nil { // bad
		return
	}
}
```

```blood
namespace app

pub fn hello(req: http.Request) -> http.Response {
    let name = req.param(0) ?? ""
    http.Response.html(200, html.Html.raw_trusted("<p>$name</p>")) // bad
}
```

## Good: each value is escaped

```ts
import { Hono } from "hono";
import { html } from "hono/html";

export const app = new Hono().get("/hello", (c) => c.html(html`<p>${c.req.query("name") ?? ""}</p>`));
```

```go
package page

import (
	"html/template"
	"net/http"
)

func hello(w http.ResponseWriter, r *http.Request, page *template.Template) {
	if err := page.Execute(w, r.FormValue("name")); err != nil {
		return
	}
}
```

```blood
namespace app

pub fn hello(req: http.Request) -> http.Response {
    let page = html.Buffer.new()
    page.element("p", [], req.param(0) ?? "")
    http.Response.html(200, page.finish())
}
```

## Look-alike: the value in plain text

```ts
import { Hono } from "hono";

export const app = new Hono().get("/hello", (c) => c.text(`Hello ${c.req.query("name") ?? ""}`));
```

```go
package page

import (
	"encoding/json/v2"
	"net/http"
)

func hello(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "application/json")
	if err := json.MarshalWrite(w, map[string]string{"name": r.FormValue("name")}); err != nil {
		return
	}
}
```

```blood
namespace app

pub fn hello(req: http.Request) -> http.Response {
    let name = req.param(0) ?? ""
    http.Response.ok("Hello $name")
}
```
