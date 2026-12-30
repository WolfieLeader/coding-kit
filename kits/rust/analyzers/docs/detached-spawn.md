# detached-spawn

Track spawned Tokio tasks in a JoinSet or TaskTracker instead of dropping the JoinHandle.

**Severity:** 🟡 Medium · **Stack:** Services · **Runs:** Outside tests, when you turn it on

## Why

Dropping a `tokio::task::JoinHandle` detaches the task instead of cancelling it. Panics inside the task are silently lost, errors go unobserved, and shutdown can exit while background work is still in flight.

## ❌ Bad

```rust
async fn handle_event(event: String) {
    tokio::spawn(async move {
        process(event).await;
    });
}
```

## ✅ Good

```rust
use tokio::task::JoinSet;

async fn handle_events(events: Vec<String>) {
    let mut tasks = JoinSet::new();
    for event in events {
        tasks.spawn(async move {
            process(event).await;
        });
    }
    while tasks.join_next().await.is_some() {}
}
```

```rust
async fn start_worker(job: String) -> tokio::task::JoinHandle<()> {
    tokio::spawn(async move {
        run_job(job).await;
    })
}
```

```rust
async fn start_supervisor(token: CancellationToken) {
    // Detached supervisor listens on cancellation token and logs its own errors.
    drop(tokio::spawn(async move {
        run_until_cancelled(token).await;
    }));
}
```

## Details

**Off by default:** on public code, 2 of 19 labeled reports were right. The other tasks log their own errors, answer through a channel, or say in a comment why they run on. Turn it on where every task has to end before the program does.

```sh
cargo coding-kit --enable detached-spawn .
```

Reports bare `tokio::spawn(...);` and `tokio::task::spawn(...);` statements whose `JoinHandle` is dropped immediately. (`let _ = tokio::spawn(...);` is already caught by Clippy's `clippy::let_underscore_future`, because `JoinHandle` implements `Future`.)

Tasks spawned through `JoinSet::spawn` or `TaskTracker::spawn`, handles bound to a variable, stored in a collection, awaited, or returned, and intentional `drop(tokio::spawn(...));` calls (which stay clean under `clippy::let_underscore_future`) all pass. Tests are skipped.
