# A value never becomes markup

A value pasted into a page is read as HTML, so a name that holds a `<script>` runs in every visitor's browser. Use what escapes each value by itself.

Checked by `no-raw-html-answer` (TypeScript), `G203` or `G705` (Go), `server-html` or `S704` (Python), `blood check` or `raw-html` (Blood) and `server-html` (Rust).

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

```py
from fastapi import FastAPI
from fastapi.responses import HTMLResponse

app = FastAPI()


@app.get("/hello")
def hello(name: str) -> HTMLResponse:
    return HTMLResponse(f"<p>{name}</p>")  # bad
```

```blood
namespace app

pub fn hello(req: http.Request) -> http.Response {
    let name = req.param(0) ?? ""
    http.Response.html(200, "<p>$name</p>") // bad
}
```

```rs
use axum::extract::Query;
use axum::response::Html;

pub struct Hello {
    pub name: String,
}

pub async fn hello(Query(q): Query<Hello>) -> Html<String> {
    Html(format!("<p>{}</p>", q.name)) // bad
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

```py
from fastapi import FastAPI
from fastapi.responses import HTMLResponse
from markupsafe import Markup

app = FastAPI()


@app.get("/hello")
def hello(name: str) -> HTMLResponse:
    return HTMLResponse(Markup("<p>{}</p>").format(Markup(name)))  # bad
```

```blood
namespace app

pub fn hello(req: http.Request) -> http.Response {
    let name = req.param(0) ?? ""
    http.Response.html(200, html.Html.raw_trusted("<p>$name</p>")) // bad
}
```

```rs
use axum::extract::Query;
use maud::{Markup, PreEscaped, html};

pub struct Hello {
    pub name: String,
}

pub async fn hello(Query(q): Query<Hello>) -> Markup {
    html! { p { (PreEscaped(q.name)) } } // bad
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

```py
from html import escape

from fastapi import FastAPI
from fastapi.responses import HTMLResponse

app = FastAPI()


@app.get("/hello")
def hello(name: str) -> HTMLResponse:
    return HTMLResponse(f"<p>{escape(name)}</p>")
```

```blood
namespace app

pub fn hello(req: http.Request) -> http.Response {
    let page = html.Buffer.new()
    page.element("p", [], req.param(0) ?? "")
    http.Response.html(200, page.finish())
}
```

```rs
use axum::extract::Query;
use maud::{Markup, html};

pub struct Hello {
    pub name: String,
}

pub async fn hello(Query(q): Query<Hello>) -> Markup {
    html! { p { (q.name) } }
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

```py
from fastapi import FastAPI
from fastapi.responses import PlainTextResponse

app = FastAPI()


@app.get("/hello")
def hello(name: str) -> PlainTextResponse:
    return PlainTextResponse(f"Hello {name}")
```

```blood
namespace app

pub fn hello(req: http.Request) -> http.Response {
    let name = req.param(0) ?? ""
    http.Response.ok("Hello $name")
}
```

```rs
use axum::extract::Query;

pub struct Hello {
    pub name: String,
}

pub async fn hello(Query(q): Query<Hello>) -> String {
    format!("Hello {}", q.name)
}
```
