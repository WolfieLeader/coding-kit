# failable-tests

**Severity:** 🟡 Medium  
**Profiles:** `all`  
**Runs:** Tests only

Empty tests, assertion-free tests, and tautologies like `#expect(true)` pass unconditionally and hide regressions across Swift Testing and XCTest.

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

One check that can fail is enough. These count as one: `#expect` and `#require`, `XCTAssert*`, a `try` whose error ends the test, a helper of the same file that checks, and a call named for a check (`verifyRoundTrip`) whose body is in another file. A disabled test is left alone.
