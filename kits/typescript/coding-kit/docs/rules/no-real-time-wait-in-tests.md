# no-real-time-wait-in-tests

Wait for something to happen, not for time to pass.

**Severity:** ⚪ Low · **Stack:** Tests · **Runs:** Tests only

## Why

A fixed wait is too short on a slow day, so the test fails at random. On every other day it only makes you wait.

## ❌ Bad

```ts
it("retries", async () => {
  start();
  await new Promise((resolve) => setTimeout(resolve, 250));
  expect(calls).toBe(2);
});
```

Playwright looks once here, and doesn't wait.

```ts
expect(await page.getByText("Saved").isVisible()).toBe(true);
```

## ✅ Good

```ts
it("retries", async () => {
  vi.useFakeTimers();
  start();
  await vi.advanceTimersByTimeAsync(250);
  expect(calls).toBe(2);
});
```

```ts
await expect(page.getByText("Saved")).toBeVisible();
```

## Details

Refuse a fixed wait: `setTimeout`, `setInterval`, `waitForTimeout`, `Bun.sleep`, Playwright `waitUntil: "networkidle"` and `waitForLoadState("networkidle")`, and one-shot Playwright checks (`isVisible({ timeout })`, `expect(await locator.isVisible())`) in tests. A pause between two looks at a condition passes, and so do a limit in `Promise.race` and a wait before a check that nothing came. A wait for a mark on the real clock (`60_000 - (Date.now() % 60_000)`) passes too, and so does a stand-in that takes a while: `vi.fn(async () => { await sleep(5); … })`.

These pass too:

- `setTimeout(resolve)` without a time. It only lets other work run first.
- A pause before the next try, in a loop or in a function that calls itself again until something changes.
- The same check right before and right after the wait, or `const before = calls.length` and then `expect(calls.length).toBe(before)`. Both show that nothing happened.
- A timer that the test stops with `clearTimeout` or `unref()`, when something else ends the promise. `await new Promise((resolve) => setTimeout(resolve, 500).unref())` is still a wait, and so is a timer that only a `finally` clears.

A random pause is a wait like any other. A `sleep` of your own is reported where it is declared, and passes when the file shows each call and each has such a reason.
