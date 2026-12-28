# require-route-security-test

Every route file needs a security test beside it.

**Severity:** 🟡 Medium · **Stack:** Security · **Runs:** Opt-in (Security)

## Why

Tests of the happy path pass when a route forgets to check who is asking. Asking for the file makes someone write that test.

## ❌ Bad

```ts
// src/routes/refund.ts
export const handler = () => refund();
```

## ✅ Good

```ts
// src/routes/refund.ts
export const handler = () => refund();

// src/routes/refund.security.test.ts
it("refuses a refund without a session", async () => {
  expect((await app.request("/refund")).status).toBe(401);
});
```

## Options

The examples use:

```json
{
  "routesDir": "src/routes",
  "testsDir": "src/routes"
}
```

## Details

Require a matching `.security.test.ts` file, with a test in it that runs, for every route module under a configured `routesDir`. For `src/routes/admin/audit.ts` it may be one of these:

- beside the route: `src/routes/admin/audit.security.test.ts`;
- in a `tests` folder beside it: `src/routes/admin/tests/audit.security.test.ts`;
- in `testsDir`, or `tests/security` without that option, under the same folders: `tests/security/admin/audit.security.test.ts`.

A file that only declares types needs no test, since no request reaches it. A file with no test, or only `it.todo()` and `it.skip()`, counts as none. A helper that holds the tests passes when its name says so: `securitySuite(app)`, `testRoute(route)`.

`routesDir` says where the server keeps its routes. In a repository that also has pages under `src/routes`, name the whole path, `"apps/api/src/routes"`, and the pages are left alone.

- `requireEndpoint: true` also asks that the test names each endpoint of the file, with a value for each parameter: `/orders/7/refund` for `app.post("/orders/:id/refund", …)`. It reads `app.get()` and its like, `createRoute({ path })` and one `basePath()` of the same file. A prefix that another file mounts the route under isn't asked for.
  With this option or the next one, a file that declares no endpoint needs no test, such as a helper between the routes. An endpoint is a call like `app.get(path, handler)`, `app.on()`, `createRoute()`, `app.openapi()` or `fastify.route({ … })`, a `@Get()`, or an export named `GET`, `POST` or `handler`. A framework that declares its routes in another way isn't seen, so leave both options off there.
- `requireMethod: true` asks for more than the path: the test has to call each endpoint by its method and its whole path. `app.request("/orders/7", { method: "DELETE" })`, `client.delete("/orders/7")` and `"DELETE /orders/7"` each cover `app.delete("/orders/:id", …)`. `POST /orders/7` and `GET /orders/7/items` don't cover `GET /orders/:id`. A call without a method is a `GET`. Options that the call doesn't write out, `{ method }` or `app.request("/orders/7", init)`, count for each method.
- `allowPaths: ["src/routes/shared"]` names files and folders between the routes that declare none.
- `forbidIndexRoutes: true` refuses an endpoint in an `index` file, which is never asked for a test. Mounting other files there passes: `app.route("/orders", orders)`.
