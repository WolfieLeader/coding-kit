# slow-test-reason

Say why a test is slow.

**Severity:** ⚪ Low · **Stack:** Tests · **Runs:** Tests only

## Why

A longer limit without a reason hides a test that has become slow by mistake.

## ❌ Bad

```ts
test.slow();
```

```ts
test.setTimeout(60_000);
```

## ✅ Good

```ts
test.slow(true, "signs up through five real pages");
```

## Details

Require a >=10-char reason on `test.slow()` and disallow undocumented `test.setTimeout()`.
