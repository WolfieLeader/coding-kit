# no-raw-html-answer

Escape what a request says before you show it on a page.

**Severity:** 🟠 High · **Stack:** Security, Hono, Services · **Runs:** Prod only

## Why

A link can carry a script in its query. A page that shows the query as it came runs that script as your site, for everyone who opens the link (cross-site scripting).

## ❌ Bad

```ts
app.get("/hello", (c) => c.html(`<p>Hello ${c.req.query("name")}</p>`));
```

```ts
app.get("/hello", (req, res) => {
  res.send(`<p>Hello ${req.query.name}</p>`);
});
```

## ✅ Good

```ts
import { html } from "hono/html";

app.get("/hello", (c) => c.html(html`<p>Hello ${c.req.query("name")}</p>`));
```

```ts
app.get("/hello", (req, res) => {
  res.send(`<p>Hello ${escapeHtml(req.query.name)}</p>`);
});
```

## Details

Reports a part of the request in the text of `c.html(…)`, `res.send(…)`, `res.write(…)` and `res.end(…)` with a tag in it, also after `res.status(404)`, `new Response(…)` and `c.body(…)` with `text/html`, `application/xhtml+xml` or `image/svg+xml`, Fastify's `reply.type("text/html").send(…)`, and `raw(…)` of `hono/html`. Hono's `html` tag and JSX escape by themselves. A function with `escape`, `encode` or `sanitize` in its name passes, unless it is for SQL, a shell or a regex. So does a replace of every `<`, and the `pathname` of the request's own URL, which holds `%3C`. Decoding it (`decodeURIComponent(url.pathname)`) brings the `<` back and is reported. Express answers `res.send(req.query.q)` with `text/html`, so that text needs no tag to be reported. `res.type("txt")` before it passes. `res.send({ … })` answers with JSON and passes. A replace of `<script>` or `<[^>]*>` leaves `<img src=x onerror=…`, and is reported. In the browser, `no-raw-html-sinks` does this work.
