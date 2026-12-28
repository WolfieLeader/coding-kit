# A service that stops on Ctrl+C also stops on SIGTERM

A terminal sends SIGINT. Kubernetes, Docker and systemd send SIGTERM, and a service that handles only the first is killed in the middle of its requests on every deploy.

Checked by `shutdown-handles-sigterm` (TypeScript), `shutdown` (Go), `stop-signal` (Python), `stop-signal` (Blood) and `stop-signal` (Rust).

## Bad: only SIGINT

```ts
import { server } from "./server.ts";

process.on("SIGINT", () => server.close()); // bad
```

```go
package main

import (
	"os"
	"os/signal"
)

func main() {
	stop := make(chan os.Signal, 1)
	signal.Notify(stop, os.Interrupt) // bad
	<-stop
}
```

```py
import signal


def install(stop):
    signal.signal(signal.SIGINT, stop)  # bad
```

```blood
namespace app

pub fn stop() -> std.sys.SignalWatcher needs { std.sys.Signals } fails { std.sys.IoError } {
    std.sys.Signals.open([.Int])? // bad
}
```

```rs
pub async fn stopped() -> std::io::Result<()> {
    tokio::signal::ctrl_c().await // bad
}
```

## Bad: SIGINT, once

```ts
import { server } from "./server.ts";

process.once("SIGINT", () => server.close()); // bad
```

```go
package main

import (
	"context"
	"os/signal"
	"syscall"
)

func main() {
	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT) // bad
	defer stop()
	<-ctx.Done()
}
```

```py
import asyncio
import signal


async def stopped() -> None:
    stop = asyncio.Event()
    asyncio.get_running_loop().add_signal_handler(signal.SIGINT, stop.set)  # bad
    await stop.wait()
```

> **No Blood case:** a watcher has no form that fires once.

```rs
use tokio::signal::unix::{SignalKind, signal};

pub async fn stopped() -> std::io::Result<()> {
    signal(SignalKind::interrupt())?.recv().await; // bad
    Ok(())
}
```

## Good: both signals

```ts
import { server } from "./server.ts";

process.on("SIGINT", () => server.close());
process.on("SIGTERM", () => server.close());
```

```go
package main

import (
	"context"
	"os/signal"
	"syscall"
)

func main() {
	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()
	<-ctx.Done()
}
```

```py
import signal


def install(stop):
    signal.signal(signal.SIGINT, stop)
    signal.signal(signal.SIGTERM, stop)
```

```blood
namespace app

pub fn stop() -> std.sys.SignalWatcher needs { std.sys.Signals } fails { std.sys.IoError } {
    std.sys.Signals.open([.Int, .Term])?
}
```

```rs
use tokio::signal::unix::{SignalKind, signal};

pub async fn stopped() -> std::io::Result<()> {
    let mut terminate = signal(SignalKind::terminate())?;
    signal(SignalKind::interrupt())?.recv().await;
    terminate.recv().await;
    Ok(())
}
```

## Good: both signals, from a list

```ts
import { server } from "./server.ts";

for (const signal of ["SIGINT", "SIGTERM"] as const) process.on(signal, () => server.close());
```

```go
package main

import (
	"os"
	"os/signal"
	"syscall"
)

func main() {
	signals := []os.Signal{syscall.SIGINT, syscall.SIGTERM}
	stop := make(chan os.Signal, 1)
	signal.Notify(stop, signals...)
	<-stop
}
```

```py
import signal


def install(stop):
    for one in (signal.SIGINT, signal.SIGTERM):
        signal.signal(one, stop)
```

```blood
namespace app

pub fn stop() -> std.sys.SignalWatcher needs { std.sys.Signals } fails { std.sys.IoError } {
    let both: Vec<std.sys.Signal> = [.Int, .Term]
    std.sys.Signals.open(both)?
}
```

> **No Rust case:** `tokio` waits for one kind of signal at a time.

## Look-alike: SIGTERM is handled in the file next to it

```ts interrupt.ts
import { server } from "./server.ts";

process.on("SIGINT", () => server.close()); // reported
```

```ts terminate.ts
import { server } from "./server.ts";

process.on("SIGTERM", () => server.close());
```

> **TypeScript differs:** Oxlint reads one file at a time. Register both signals in one place, which is also easier to read.

```go interrupt.go
package main

import (
	"os"
	"os/signal"
)

func onInterrupt(stop chan os.Signal) { signal.Notify(stop, os.Interrupt) }
```

```go terminate.go
package main

import (
	"os"
	"os/signal"
	"syscall"
)

func onTerminate(stop chan os.Signal) { signal.Notify(stop, syscall.SIGTERM) }
```

```py interrupt.py
import signal


def install(stop):
    signal.signal(signal.SIGINT, stop)  # reported
```

```py terminate.py
import signal


def install(stop):
    signal.signal(signal.SIGTERM, stop)
```

> **Python differs:** its command reads one file at a time, too. Handle both signals in one place.

> **No Blood case:** one watcher holds every signal that a service stops on, so two files can't share the work.

```rs interrupt.rs
pub async fn interrupted() -> std::io::Result<()> {
    tokio::signal::ctrl_c().await // reported
}
```

```rs terminate.rs
use tokio::signal::unix::{SignalKind, signal};

pub async fn terminated() -> std::io::Result<()> {
    signal(SignalKind::terminate())?.recv().await;
    Ok(())
}
```

> **Rust differs:** its command reads one file at a time, too. Handle both signals in one place.

## Look-alike: a signal that stops nothing

```ts
import { reload } from "./config.ts";

process.on("SIGHUP", () => reload());
```

```go
package main

import (
	"os"
	"os/signal"
	"syscall"
)

func onReload(reload chan os.Signal) { signal.Notify(reload, syscall.SIGHUP) }
```

```py
import signal


def on_reload(reload):
    signal.signal(signal.SIGHUP, reload)
```

```blood
namespace app

pub fn on_reload() -> std.sys.SignalWatcher needs { std.sys.Signals } fails { std.sys.IoError } {
    std.sys.Signals.open([.Hup])?
}
```

```rs
use tokio::signal::unix::{SignalKind, signal};

pub async fn on_reload() -> std::io::Result<()> {
    signal(SignalKind::hangup())?.recv().await;
    Ok(())
}
```
