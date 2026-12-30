# unbounded-channel

Use a bounded channel with an explicit capacity instead of an unbounded queue.

**Severity:** 🟡 Medium · **Stack:** Services · **Runs:** Outside tests, when you turn it on

## Why

When producers outpace consumers, an unbounded channel queues messages without applying backpressure until the process exhausts memory and is killed by the OOM killer.

## ❌ Bad

```rust
use tokio::sync::mpsc;

fn start_queue() -> (mpsc::UnboundedSender<String>, mpsc::UnboundedReceiver<String>) {
    mpsc::unbounded_channel()
}
```

```rust
fn start_flume() -> (flume::Sender<String>, flume::Receiver<String>) {
    flume::unbounded()
}
```

```rust
fn start_crossbeam() -> (crossbeam_channel::Sender<String>, crossbeam_channel::Receiver<String>) {
    crossbeam_channel::unbounded()
}
```

## ✅ Good

```rust
use tokio::sync::mpsc;

fn start_queue() -> (mpsc::Sender<String>, mpsc::Receiver<String>) {
    mpsc::channel(256)
}
```

```rust
fn start_flume() -> (flume::Sender<String>, flume::Receiver<String>) {
    flume::bounded(256)
}
```

```rust
fn start_crossbeam() -> (crossbeam_channel::Sender<String>, crossbeam_channel::Receiver<String>) {
    crossbeam_channel::bounded(256)
}
```

## Details

**Off by default:** on public code, none of 12 labeled reports was right. Those channels carry what one person types, a few commands, or one small message from each worker, and what fills a channel is in another file. Turn it on where requests go into a channel.

```sh
cargo coding-kit --enable unbounded-channel .
```

Reports calls to `tokio::sync::mpsc::unbounded_channel`, `futures::channel::mpsc::unbounded`, `flume::unbounded`, `crossbeam_channel::unbounded` (and `crossbeam::channel::unbounded`), and `async_channel::unbounded` in service and library code.

Synchronous CLI entrypoints (files with a synchronous `fn main` parsing CLI arguments via `clap`, `argh`, `pico_args`, or `env::args` and no async runtime or server) and tests are skipped. For control channels bounded by construction (such as one-shot shutdown messages), document the bound with `// coding-kit: allow[unbounded-channel] -- <reason>`.

Pick a bounded capacity suited to your workload and decide what happens when the queue is full (`send().await` backpressure, `try_send` shedding, or coalescing).
