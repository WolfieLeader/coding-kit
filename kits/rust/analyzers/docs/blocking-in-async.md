# blocking-in-async

Don't call blocking I/O, sleep, or sync subprocesses directly inside async code.

**Severity:** 🟠 High · **Stack:** Services · **Runs:** Outside tests, when you turn it on

## Why

Async runtimes such as Tokio run many tasks on a small pool of worker threads. Blocking filesystem calls, `std::thread::sleep`, `reqwest::blocking`, or synchronous `std::process::Command::output()` park the worker thread and stall unrelated tasks sharing the runtime.

## ❌ Bad

```rust
async fn load_config(path: &str) -> std::io::Result<String> {
    std::fs::read_to_string(path)
}
```

```rust
use std::time::Duration;

async fn backoff() {
    std::thread::sleep(Duration::from_millis(50));
}
```

```rust
async fn fetch_status(url: &str) -> reqwest::Result<String> {
    reqwest::blocking::get(url)?.text()
}
```

```rust
use std::process::Command;

async fn git_head() -> std::io::Result<std::process::Output> {
    Command::new("git").args(["rev-parse", "HEAD"]).output()
}
```

## ✅ Good

```rust
async fn load_config(path: &str) -> std::io::Result<String> {
    tokio::fs::read_to_string(path).await
}
```

```rust
async fn load_sync_in_pool(path: String) -> std::io::Result<String> {
    tokio::task::spawn_blocking(move || std::fs::read_to_string(path))
        .await
        .map_err(std::io::Error::other)?
}
```

```rust
use std::time::Duration;

async fn backoff() {
    tokio::time::sleep(Duration::from_millis(50)).await;
}
```

```rust
async fn git_head() -> std::io::Result<std::process::Output> {
    tokio::process::Command::new("git")
        .args(["rev-parse", "HEAD"])
        .output()
        .await
}
```

## Details

**Off by default:** on public code, 1 of 19 labeled reports was right. The others make one small file call in a command or while a program starts, where nothing else waits. The same call in a request holds up everyone on that thread, and the file doesn't show which of the two it is. Turn it on for a server.

```sh
cargo coding-kit --enable blocking-in-async .
```

Reports direct calls inside `async fn` bodies and `async` blocks to:

- Blocking `std::fs` operations (`read`, `read_to_string`, `write`, `copy`, `rename`, `remove_*`, `create_dir*`, `read_dir`, `metadata`, `symlink_metadata`, `canonicalize`, `hard_link`, `soft_link`, `read_link`, `set_permissions`, `exists`, `try_exists`, `File::open`, `File::create`, `File::create_new`, and `OpenOptions::open`). Non-I/O constructors such as `Permissions::from_mode` and `OpenOptions::new` are allowed.
- `std::thread::sleep`
- `reqwest::blocking::*`
- `std::process::Command::new(...).output()` and `.status()` (chained or on a local `Command` variable)

Calls inside `spawn_blocking` (free function or method on `Handle`, `JoinSet`, or `TaskTracker`), `block_in_place`, `actix_web::web::block`, `blocking::unblock`, `std::thread::spawn`, `std::thread::Builder::new().spawn`, `rayon::spawn` / rayon `pool.spawn`, `pool.run(...)` with a closure, top-of-`#[tokio::main]` startup statements before the first `.await` or spawn, synchronous functions, and tests are allowed.
