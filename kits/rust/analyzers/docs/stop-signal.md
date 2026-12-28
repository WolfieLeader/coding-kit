# stop-signal

Handle `SIGTERM` wherever you handle `SIGINT`.

**Severity:** 🟡 Medium · **Stack:** Services · **Runs:** Outside tests

## Why

Docker, Kubernetes and systemd send `SIGTERM`, not Ctrl+C. A service that waits only for `ctrl_c()` is killed in the middle of its requests on every deploy.

## ❌ Bad

```rust
async fn stopped() {
    tokio::signal::ctrl_c().await.ok();
}
```

```rust
use tokio::signal::unix::{SignalKind, signal};

async fn stopped() -> std::io::Result<()> {
    signal(SignalKind::interrupt())?.recv().await;
    Ok(())
}
```

## ✅ Good

```rust
use tokio::signal::unix::{SignalKind, signal};

async fn stopped() -> std::io::Result<()> {
    let mut terminate = signal(SignalKind::terminate())?;
    tokio::select! {
        _ = tokio::signal::ctrl_c() => {}
        _ = terminate.recv() => {}
    }
    Ok(())
}
```

## Details

Reports the first `tokio::signal::ctrl_c()` or `SignalKind::interrupt()` in a file that names no `SignalKind::terminate()` and no `SIGTERM`. A `SIGTERM` that the file only sends, `kill(child, SIGTERM)`, handles nothing.

The rule reads one file at a time: wait for both signals in one place, which is also easier to read. It doesn't read the crate `ctrlc`, whose feature `termination` adds `SIGTERM` in `Cargo.toml`.

A command that a person runs in a terminal may need only Ctrl+C. Turn the rule off for it with `--allow stop-signal`, or wait for both signals.
