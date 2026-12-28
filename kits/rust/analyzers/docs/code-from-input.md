# code-from-input

Never run or load what a request sends.

**Severity:** 🔴 Critical · **Stack:** Security · **Runs:** Outside tests

## Why

A plugin and a script are code, and a template can call what you gave it and loop until the server is out of memory. Whoever picks one, or writes it, runs their code as our server.

## ❌ Bad

```rust
use axum::extract::Query;
use libloading::Library;

async fn run(Query(q): Query<Run>) -> Result<Library, libloading::Error> {
    unsafe { Library::new(format!("/srv/plugins/{}.so", q.name)) }
}
```

```rust
use axum::Json;

async fn preview(Json(mail): Json<Mail>) -> Result<String, minijinja::Error> {
    let env = minijinja::Environment::new();
    env.render_str(&mail.text, ())
}
```

## ✅ Good

```rust
use axum::extract::Query;
use libloading::Library;

const PLUGINS: [&str; 2] = ["search", "export"];

async fn run(Query(q): Query<Run>) -> Result<Library, Error> {
    if !PLUGINS.contains(&q.name.as_str()) {
        return Err(Error::NoSuchPlugin);
    }
    Ok(unsafe { Library::new(format!("/srv/plugins/{}.so", q.name)) }?)
}
```

```rust
use axum::Json;
use minijinja::context;

async fn preview(Json(mail): Json<Mail>) -> Result<String, minijinja::Error> {
    let env = minijinja::Environment::new();
    env.render_str("Hello {{ name }}", context! { name => mail.name })
}
```

## Details

A part of a request that names the library of `libloading`'s `Library::new`, that is a script for `lua.load`, or that is the text of a template: `render_str`, `template_from_str` and `add_template` of minijinja, and the same calls of Tera and Handlebars. The name of a template passes, because it only picks one of yours.

What a request sends comes through an extractor of axum or actix-web (`Query`, `Form`, `Json`, `Path`, `RawQuery`), a header, `req.match_info()` or `uri.query()`. Numbers and IDs are left out, by their type or by that of the field when its struct is in the same file. The rule follows the rest through the variables of one function. It passes on the lines that run only after a check against something of our own: a list, a fixed value, `matches!`, a whole pattern (`^...$`), only letters and digits (`all(|c| c.is_ascii_alphanumeric())`), or a function such as `is_known(&name)`.
