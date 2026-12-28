# no-mocked-api-in-journeys

Don't fake your own API in an end-to-end test.

**Severity:** 🟡 Medium · **Stack:** Tests · **Runs:** Tests only (E2E)

## Why

The point of the test is to see whether the page and the server agree. With a made-up answer it passes while the real one is broken. A made-up failure is fine.

## ❌ Bad

```ts
// e2e/checkout.spec.ts
await page.route("**/api/orders", (route) => route.fulfill({ json: [] }));
```

```ts
// e2e/checkout.spec.ts
const orders = "**/api/orders";
await page.route(orders, (route) => route.fulfill({ json: [] }));
```

## ✅ Good

```ts
// e2e/checkout.spec.ts
await page.route("**/api/orders", (route) => route.fulfill({ status: 503 }));
```

```ts
// e2e/checkout.spec.ts
await expect(page.getByText("Order sent")).toBeVisible();
```

## Details

Refuse `page.route()`/`context.route()` answering first-party API endpoints with an invented success in E2E journey tests; injected faults and changed copies of a real answer pass. So does the API of another site, also as a pattern: `/^https:\/\/stripe\.com\/api\//`.

A pattern in a `const` of the same file is read, also in parts: `` `${api}/orders` ``. One that a helper gets from its callers isn't. Files that the site serves pass, `/api/logo.png` and `/assets/api/`, and so does a page about the API, `/docs/api/orders`. A file in the query, `/api/export?file=a.png`, makes no static file, and neither does `.json` or `.js*`.

A regular expression counts in each way to write it: `/\/api\b/`, `/\/api(?:\/|$)/` and `new RegExp("/api/")`. Each text that a group stands for is read by itself, so `/\/(?:api|rpc)\/orders/` counts, and `/\/(?:assets|docs)\/api\//` passes. A `status` that comes from a variable passes, `for (const status of [500, 503])`, since such tests go through the failures.

`apiPrefixes` replaces the default, `/api/`, with your own. Each one is a part of the path, or a regular expression for it: `"/(?:orders|accounts)\\b"`, or `"^/orders"` for a path that starts there. One with a glob's `*` at its start, `"**/rpc/"`, counts as text.

A handler that never answers passes, `() => new Promise(() => {})`: the page stays in its loading state, and nothing is made up. A handler that a helper of the same file wraps is read too, `only("GET", (route) => route.abort())`, and so is a function of the file that gets the `route`. One from another file isn't, so it is reported.

`allowPaths: ["e2e/errors"]` names files and folders that hold no journey.
