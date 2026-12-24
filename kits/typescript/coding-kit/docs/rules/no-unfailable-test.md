# no-unfailable-test

Write a test that can fail.

**Severity:** 🟡 Medium · **Stack:** Tests · **Runs:** Tests only

## Why

A test that checks nothing, or compares two fixed values, stays green when the code breaks.

## ❌ Bad

```ts
it("adds an order", () => {
  addOrder(order);
});
```

```ts
it("works", () => {
  expect(true).toBe(true);
});
```

## ✅ Good

```ts
it("adds an order", () => {
  addOrder(order);
  expect(listOrders()).toHaveLength(1);
});
```

## Details

Refuse a test that calls code, waits for nothing and checks nothing, and constant or restated assertions. A wait for a condition counts, and a wait for time (`waitForTimeout`) doesn't. A test whose title claims that nothing throws ("accepts an empty patch") may have no check. A count or a switch of an imported object passes after an `await`: `expect(limiter.inFlight).toBe(0)`.
