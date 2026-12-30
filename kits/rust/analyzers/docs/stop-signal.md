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

Reports the first `tokio::signal::ctrl_c()`, `SignalKind::interrupt()` or `ctrlc::set_handler()` in a file that names no `SignalKind::terminate()` and no `SIGTERM`. A `SIGTERM` that the file only sends, `kill(child, SIGTERM)`, handles nothing.

The rule reads one file at a time: wait for both signals in one place, which is also easier to read. `ctrlc::set_handler()` passes when the `Cargo.toml` of the crate or its workspace turns on the feature `termination`, which adds `SIGTERM`.

A command that a person runs in a terminal may need only Ctrl+C. A file passes when it reads arguments (`clap`, `argh`, `pico_args`, `env::args`), prints or asks (`println!`, `stdin`, `dialoguer`), and shows nothing that works until someone stops it: a server, a `loop`, a `spawn`, or a name such as `worker`, `queue` or `consumer`. Turn the rule off for another one with `--allow stop-signal`, or wait for both signals.
