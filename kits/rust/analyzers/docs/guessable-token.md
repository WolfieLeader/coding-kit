# guessable-token

Make a token with a secure generator, and not with a fast one.

**Severity:** 🟠 High · **Stack:** Security · **Runs:** Outside tests

## Why

A fast generator is a formula. Whoever sees enough of its numbers can work out the next ones, and so the next reset link.

## ❌ Bad

```rust
fn reset_token() -> String {
    std::iter::repeat_with(fastrand::alphanumeric).take(32).collect()
}
```

```rust
use rand::rngs::StdRng;
use rand::{Rng, SeedableRng};

fn invite(user: &mut User, now: u64) {
    let mut numbers = StdRng::seed_from_u64(now);
    let code = numbers.random_range(100_000..1_000_000);
    user.otp = format!("{code}");
}
```

## ✅ Good

```rust
fn reset_token() -> Result<[u8; 32], getrandom::Error> {
    let mut token = [0; 32];
    getrandom::fill(&mut token)?;
    Ok(token)
}
```

```rust
fn wait(milliseconds: u64) -> u64 {
    milliseconds + fastrand::u64(0..100)
}
```

## Details

Reports a number of `fastrand`, of a generator that isn't secure (`SmallRng`, `Pcg64`, `Xoshiro256PlusPlus` and the like) of one that is made with `seed_from_u64`, or of one that is made with `from_seed` from a seed that is written in the code, when it ends up under a name nobody may guess: a token, a password, a secret, a key such as `api_key` or `signing_key`, a one-time code, a nonce or a session ID. The name can be a variable, a field, a key of a `json!`, or the function that returns it. The rule follows the number through the variables of a function, through `format!`, and through a function of the same file that returns it, such as `random_text()`.

It leaves out `rand::rng()` and `rand::random()`, which are secure, and one item that is picked from a list: `let token = fastrand::choice(&tokens)` makes no new secret. It doesn't follow a value into another file, and doesn't know which generator an `impl Rng` is.

Code in tests is left out: `#[test]`, `#[cfg(test)]`, and files in `tests` and `benches`.
