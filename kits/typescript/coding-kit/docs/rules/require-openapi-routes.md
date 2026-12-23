# require-openapi-routes

Write Hono routes with `createRoute`, so each one is checked and documented.

**Severity:** ⚪ Low · **Stack:** Hono · **Runs:** Opt-in (Hono OpenAPI)

## Why

A route added with `.get()` is missing from the OpenAPI document, and nothing checks its input. Without `required: true`, a request with no `Content-Type` skips the check of the body.

## ❌ Bad

```ts
import { OpenAPIHono } from "@hono/zod-openapi";

app.get("/users", (c) => c.json([]));
```

```ts
import { createRoute } from "@hono/zod-openapi";

createRoute({ method: "post", path: "/users", request: { body: { content } }, responses });
```

## ✅ Good

```ts
import { createRoute } from "@hono/zod-openapi";

const route = createRoute({
  method: "post",
  path: "/users",
  request: { body: { required: true, content } },
  responses,
});
app.openapi(route, (c) => c.json(create(c.req.valid("json"))));
```

## Details

Require `createRoute()` + `c.req.valid()` + `request.body.required: true` on Hono OpenAPI routes.
