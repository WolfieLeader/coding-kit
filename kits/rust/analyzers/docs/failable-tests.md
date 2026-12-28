# failable-tests

Write a test that can fail.

**Severity:** 🟡 Medium · **Stack:** Tests · **Runs:** Tests only

## Why

A test that checks nothing, or only what is always true, stays green when the code breaks. It costs time and says the code works.

## ❌ Bad

```rust
#[test]
fn adds_an_order() {
    add("book");
}
```

```rust
#[tokio::test]
async fn adds_an_order() {
    add("book").await;
    assert!(true);
}
```

## ✅ Good

```rust
#[test]
fn adds_an_order() {
    assert_eq!(add("book"), 1);
}
```

```rust
#[test]
fn adds_an_order() -> Result<(), Error> {
    add("book")?;
    Ok(())
}
```

## Details

Reports a test in which nothing can fail: it has no check, or only checks such as `assert!(true)`, `assert_eq!(1, 1)`, `assert_eq!(x, x)` and `assert_eq!(DEFAULT_PORT, 8080)`. One check that can fail is enough. The report stands on the test, and Clippy's `assertions_on_constants` and `eq_op` on the assertion itself.

These count as a check: a macro that asserts or panics, or one that the rule doesn't know; `unwrap`, `expect` and `?`; `#[should_panic]`; a test that returns something, such as a `Result`; a call whose name says that it checks (`verify`, `check_user`, `assert_send`); a function of the file's tests that checks, or that only asks the compiler (`fn is_send<T: Send>() {}`); and one from a module for tests, such as `common::run_case()`.

A test is a function with `#[test]`, `#[tokio::test]`, `#[rstest]` or the like. An `#[ignore]`d one is left alone.

A test that only shows that the code doesn't panic is reported too. Assert something it gives back, or name a helper for what it checks.
