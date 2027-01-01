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

- **A wait that shows that nothing came.** Every check after it expects `0`, `nil` or something empty, or a value that the test had before the wait. The test must not have filled or called the same thing itself: after `queue.add(job)`, an empty queue says that the work is done.
- **A wait that shows that nothing changed.** The same check, or `let old = clock.time`, stands right before the wait and again right after it.
- **No wait at all:** a sleep of zero.

`#expect(!model.isLoading)` is reported, because a signal can say that the work has ended. So is a sleep in a closure, such as `Task { }`, in a helper, in a route of a test server, and in a time limit of your own, because nothing in the function tells whether the test waits for it. Many of these are right as they are. Give such a place an exception with its reason.
