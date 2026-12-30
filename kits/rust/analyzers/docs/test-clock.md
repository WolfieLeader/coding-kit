# test-clock

Don't let a test wait for real time.

**Severity:** ⚪ Low · **Stack:** Tests · **Runs:** Tests only, without integration and end-to-end ones

## Why

A fixed wait is too short on a busy machine, so the test fails at random, and too long on every other one.

## ❌ Bad

```rust
use std::time::Duration;

#[tokio::test]
async fn forgets() {
    let cache = Cache::new(Duration::from_millis(50));
    cache.set("a", 1);
    tokio::time::sleep(Duration::from_millis(60)).await;
    assert!(cache.is_expired("a"));
}
```

## ✅ Good

```rust
use std::time::Duration;

#[tokio::test(start_paused = true)]
async fn forgets() {
    let cache = Cache::new(Duration::from_secs(50));
    cache.set("a", 1);
    tokio::time::sleep(Duration::from_secs(60)).await;
    assert!(cache.is_expired("a"));
}
```

```rust
use std::time::{Duration, Instant};

#[test]
fn starts() {
    let start = Instant::now();
    while start.elapsed() < Duration::from_secs(5) && !is_ready() {
        std::thread::sleep(Duration::from_millis(10));
    }
    assert!(is_ready());
}
```

## Details

Reports `std::thread::sleep()` and an awaited `tokio::time::sleep()` or `sleep_until()` in a test, and in a function of a test file or of a `#[cfg(test)]` module that asserts something after it. These pass:

- **A test with a clock that stands still:** `start_paused = true`, or a call of `tokio::time::pause()`. Its sleeps pass at once. `std::thread::sleep()` blocks there too, so don't mix the two.
- **A sleep of no time,** `Duration::ZERO`.
- **A pause between two looks at a condition.** A loop that looks only at the clock, at its own count or at the row of a table is a fixed wait.
- **A wait that shows that nothing came:** the next check is `assert!(calls.is_empty())`, `assert_eq!(calls, 0)`, `assert_eq!(jobs.try_recv(), Err(Empty))` or the like, also after a look, `let calls = load();`.
- **A wait that shows that nothing changed:** the same check stands before it and after it, or the next check compares with what the same call gave before it: `let before = rows(); ...; assert_eq!(rows(), before)`.
- **A sleep that gets cut off,** in `timeout()` or as an arm of `select!`.
- **A stand-in for slow code:** a closure, an `async` block or a function that sleeps and then asserts nothing.

Files and folders with `integration` or `e2e` in their name, such as `integration_tests`, are left out. The `tests` folder of a crate is read.
