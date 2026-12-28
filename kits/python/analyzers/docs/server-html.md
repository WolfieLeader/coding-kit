# server-html

Escape each value before it goes into a page.

**Severity:** 🟠 High · **Stack:** Security · **Runs:** Outside tests

## Why

A value that is pasted into a page is read as HTML. A name with a `<script>` in it runs in the browser of everyone who opens the page, as your site (cross-site scripting).

## ❌ Bad

```python
from fastapi import FastAPI
from fastapi.responses import HTMLResponse

app = FastAPI()


@app.get("/hello")
def hello(name: str) -> HTMLResponse:
    return HTMLResponse(f"<p>Hello {name}</p>")
```

Flask answers with HTML when a route returns a text.

```python
from flask import Flask, request

app = Flask(__name__)


@app.route("/hello")
def hello() -> str:
    return "<p>Hello %s</p>" % request.args["name"]
```

## ✅ Good

```python
from html import escape

from fastapi import FastAPI
from fastapi.responses import HTMLResponse

app = FastAPI()


@app.get("/hello")
def hello(name: str) -> HTMLResponse:
    return HTMLResponse(f"<p>Hello {escape(name)}</p>")
```

```python
from flask import Flask, render_template, request

app = Flask(__name__)


@app.route("/hello")
def hello() -> str:
    return render_template("hello.html", name=request.args["name"])
```

## Details

A part of a request, or a field such as `user.name` or `row["title"]`, in the text of an `HTMLResponse`, of a `Response` with `text/html`, of Django's `HttpResponse`, or of what a Flask route or one with `response_class=HTMLResponse` returns. The last three count only when the text has a tag in it. The rule follows the value through f-strings, `+`, `%`, `format`, `join` and variables.

What a function gives back passes, so `escape(name)` and `template.render(name=name)` do. So do numbers by their name (`post.id`, `order.total`), a field that already holds HTML by its name (`mail.html_body`), and what the program wrote (`settings.title`, a constant).

Ruff's `S704` reports `Markup(value)`, and `S701` a Jinja environment without `autoescape`.
