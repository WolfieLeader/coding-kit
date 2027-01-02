# test-clock

**Severity:** ⚪ Low  
**Profiles:** `all`  
**Runs:** Tests only, without integration and end-to-end ones

Fixed sleeps slow test suites and flake under CI load; inject a `Clock` or wait on a condition.

## Bad

```swift
@Test func waits() async throws {
  try await Task.sleep(for: .seconds(1))
  #expect(ready)
}
```

## Good

```swift
@Test func waits() async throws {
  try await testClock.sleep(for: .seconds(1))
  #expect(ready)
}
```

## Details

A loop that sleeps until something is true passes, such as `while !ready { }` or `for _ in 0..<100 where !ready { }`. A loop that moves its own condition is reported, because it always waits as long: it counts, reads the time, sets its flag to a fixed value, or asks for a constant.

These pass too:

- **A wait that shows that nothing changed,** when the test itself proves it: the same check stands right before the wait and again right after it, or the check compares with a value that the test read right before it (`let old = clock.time`).
- **No wait at all:** a sleep of zero.

A check for nothing is reported on its own, because it may wait for a change: `#expect(queue.isEmpty)` after `enqueue(job)`, `#expect(store.token == nil)` after a logout, and `#expect(!model.isLoading)`. Make the check before the wait too, or wait for a signal. Also reported is a sleep in a closure, such as `Task { }`, in a helper, in a route of a test server, and in a time limit of your own, because nothing in the function tells whether the test waits for it. Many of these are right as they are. Give such a place an exception with its reason.
