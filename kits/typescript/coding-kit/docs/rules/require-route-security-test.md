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

Require a matching `.security.test.ts` file for every route module under a configured `routesDir`.
