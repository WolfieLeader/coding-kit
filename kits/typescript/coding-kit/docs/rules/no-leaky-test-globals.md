# no-leaky-test-globals

Change a global with `vi.stubEnv` or `vi.stubGlobal`.

**Severity:** ⚪ Low · **Stack:** Tests · **Runs:** Tests only

## Why

A change you make by hand stays for the next test, which then passes or fails depending on the order. Vitest puts a stub back.

## ❌ Bad

```ts
test("reads the URL", () => {
  process.env.API_URL = "http://localhost";
});
```

```ts
test("loads", () => {
  globalThis.fetch = fakeFetch;
});
```

## ✅ Good

```ts
test("loads", () => {
  vi.stubEnv("API_URL", "http://localhost");
  vi.stubGlobal("fetch", fakeFetch);
});
```

## Details

Refuse direct `process.env`/`globalThis`/`window` mutation in a Vitest test file; use `vi.stubEnv`/`vi.stubGlobal`. Setup files, and Playwright's browser callbacks, may set globals.
