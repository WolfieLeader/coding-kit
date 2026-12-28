# server-html

Escape each value before it goes into a page.

**Severity:** 🟠 High · **Stack:** Security · **Runs:** Outside tests

## Why

A value that is pasted into a page is read as HTML. A name with a `<script>` in it runs in the browser of everyone who opens the page, as your site (cross-site scripting).

## ❌ Bad

```rust
use axum::extract::Query;
use axum::response::Html;

async fn hello(Query(q): Query<Hello>) -> Html<String> {
    Html(format!("<h1>Hello {}</h1>", q.name))
}
```

## ✅ Good

```rust
use axum::extract::Query;
use maud::{Markup, html};

async fn hello(Query(q): Query<Hello>) -> Markup {
    html! { h1 { "Hello " (q.name) } }
}
```

```rust
use axum::extract::Query;
use axum::response::Html;
use html_escape::encode_text;

async fn hello(Query(q): Query<Hello>) -> Html<String> {
    Html(format!("<h1>Hello {}</h1>", encode_text(&q.name)))
}
```

## Details

A part of a request, or a field such as `user.name`, in the text of an `Html` of axum, actix-web or warp, of Rocket's `RawHtml`, of an answer with `text/html`, or of maud's `PreEscaped`, also inside `html!`. The rule follows the value through `format!`, `+`, `push_str`, `write!`, `map`, `collect` and variables.

What a function gives back passes, so `encode_text(&name)` and `template.render()` do. So do numbers, by the type of the field when its struct is in the same file or by their name (`post.id`, `order.total`), a field that already holds HTML by its name (`mail.body_html`), and what the program wrote (`settings.title`, a constant).
