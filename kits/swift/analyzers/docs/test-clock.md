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

A sleep inside a stub passes too: a closure assigned to a member (`client.load = { }`), given to a call or a variable that is named a stub, mock, fake, or fixture, or passed as `handler:`. A sleep of a minute or more in any other closure that the test stores or passes by a label stands for something that never answers.
