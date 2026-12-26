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

Refuse a test that calls code, waits for nothing and checks nothing, and constant or restated assertions. A wait for a condition counts, and a wait for time (`waitForTimeout`) doesn't. A test whose title claims that nothing throws ("accepts an empty patch") may have no check. A count or a switch of an imported object passes after an `await` or a call that may change it: `reset(); expect(limiter.inFlight).toBe(0)`. A call on the test runner or on a plain global (`expect.assertions(1)`, `vi.clearAllMocks()`, `console.log()`, `Number("1")`) changes nothing. One that moves the clock, or sets what a getter reads, may: `vi.advanceTimersByTime(1000)`, `vi.useFakeTimers()`, `vi.setSystemTime(…)`, `vi.stubEnv("MAX", "100")`, `vi.stubGlobal(…)` and `vi.spyOn(…)`. So does a list of one module held against another's: `expect(KINDS).toEqual([...SMALL, "large"])`.

`assertFunctionNames: ["looksLike"]` names helpers of your own that check something, where their name doesn't say it. `assert…`, `check…`, `expect…`, `must…`, `should…` and `verify…` count without it.

A length, a count or a size is never below zero, so `expect(list.length).toBeGreaterThanOrEqual(0)` can't fail, and neither can `.toBeGreaterThan(-1)` or a value held against itself, `expect(total).toBe(total)`.
