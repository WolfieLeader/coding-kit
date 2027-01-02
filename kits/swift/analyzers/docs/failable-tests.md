# failable-tests

**Severity:** 🟡 Medium  
**Profiles:** `all`  
**Runs:** Tests only

Empty tests, tests that end in a pause, and tautologies like `#expect(true)` pass unconditionally and hide regressions across Swift Testing and XCTest.

## Bad

```swift
@Test func emptyCheck() {
  #expect(true)
}
```

## Good

```swift
@Test func addsNumbers() {
  #expect(add(2, 2) == 4)
}
```

## Details

A test that only runs code passes: it still fails when the code throws, traps, or no longer compiles. It is reported when it shows that a check is missing: a pause, an error that `try?` or a `catch` drops, a comparison that nobody reads (`_ = sum == 4`), a check or a `TODO` in a comment, or an `expectation` that nobody waits for.

In every other test, one check that can fail is enough. These count as one: `#expect` and `#require`, `XCTAssert*`, a `try` whose error ends the test, a helper of the same file that checks, and a call named for a check (`verifyRoundTrip`) whose body is in another file. A disabled test is left alone.
