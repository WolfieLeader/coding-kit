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

```ts
it("starts without a filter", () => {
  const filter = "none";
  expect(filter).toBe("none");
});
```

```ts
it("adds a sale", () => {
  expect(total([10, 5])).toBe(15);
});

it("adds a refund", () => {
  expect(total([10, 5])).toBe(15);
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

Refuse a test that calls code, waits for nothing and checks nothing, and constant or restated assertions. A wait for a condition counts, and a wait for time (`waitForTimeout`) doesn't. A query that throws when nothing is there is a check when it is the whole statement: Testing Library's `screen.getByText("Paid");` (not a `const screen` that the test makes of something else) and Cypress's `cy.get("li");`. In `click(screen.getByText("Pay"))` it only finds the button. Playwright's `page.getByText("Paid")` is no check, because it looks for nothing until something uses it. A test whose title claims that nothing throws ("accepts an empty patch") may have no check. Neither needs one that runs a program with `execFileSync` or `execSync`, which throw when it fails, nor one that throws by itself: `if (status !== 0) throw new Error(stderr)`. `spawnSync` alone throws nothing, and an error that the test catches fails nothing. A count or a switch of an imported object passes after an `await` or a call that may change it: `reset(); expect(limiter.inFlight).toBe(0)`. A call on the test runner or on a plain global (`expect.assertions(1)`, `vi.clearAllMocks()`, `console.log()`, `Number("1")`) changes nothing. One that moves the clock, or sets what a getter reads, may: `vi.advanceTimersByTime(1000)`, `vi.useFakeTimers()`, `vi.setSystemTime(…)`, `vi.stubEnv("MAX", "100")`, `vi.stubGlobal(…)` and `vi.spyOn(…)`. So does a list of one module held against another's: `expect(KINDS).toEqual([...SMALL, "large"])`.

`assertFunctionNames: ["looksLike"]` names helpers of your own that check something, where their name doesn't say it. `assert…`, `check…`, `expect…`, `must…`, `should…` and `verify…` count without it, and so does a longer name that ends in the check: `renderAndExpect`, `saveAndVerify`.

`test.each`, `test.for`, `test.skipIf` and `test.runIf` are read like `test`. A table whose rows bring the check passes: `test.each(cases)("%s", (_name, run) => run())`.

Two tests of one block that are the same but for their names are reported, because the second one's case is never tested. Tests of different `describe` blocks aren't compared, since each may set up its own state. `duplicateBody: false` turns this off.

`resultShapeOnly: true` also reports a test whose every check is `toBeDefined()`, `toBeTruthy()`, `not.toThrow()` or a bare `toHaveBeenCalled()`: a wrong result passes it.

A length, a count or a size is never below zero, so `expect(list.length).toBeGreaterThanOrEqual(0)` can't fail, and neither can `.toBeGreaterThan(-1)` or a value held against itself, `expect(total).toBe(total)`.

A test that only compares values it wrote itself, `const mode = "none"; expect(mode).toBe("none")`, is reported as a whole. One check of a real result beside them is enough. A `const` with a type of its own passes, `const isSame: Same<Order, Row> = true`, because there the compiler does the check.

Four more options are off at first:

- `strictMatchers: true` reads more matchers than `resultShapeOnly` does. It reports a test whose every check also passes for many wrong results: `toBeInstanceOf()`, `toBeFalsy()`, `not.toBeNull()`, `toHaveProperty("id")` without a value, `toEqual(expect.anything())`, a length above 0, or the same call on both sides. One exact check beside them is enough.
- `checkEmptyEvery: true` reports `expect(rows.every(isOpen)).toBe(true)`, which passes for no rows at all. It passes when the list is written out, or when the test looks at its length first.
- `conditionalOnly: true` reports a test whose every check stands in a branch that may not run: an `if`, a `? :`, an `&&` or a `catch`. It passes when both sides check, when the test throws or calls `expect.fail()`, and with `expect.assertions(1)`. A loop and a callback count as run. Two `if`s that ask opposite things are reported, so write them as `if` and `else`.
- `allowPinnedConstants: true` lets a test hold a constant to its value of today, for a price list or a version that others rely on. Where that is the only check of a test, it is still reported.
