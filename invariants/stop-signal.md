# A service that stops on Ctrl+C also stops on SIGTERM

A terminal sends SIGINT. Kubernetes, Docker and systemd send SIGTERM, and a service that handles only the first is killed in the middle of its requests on every deploy.

Checked by `shutdown-handles-sigterm` (TypeScript), `shutdown` (Go) and `stop-signal` (Blood).

> **No Python case:** its kit has no rule to compare yet.

> **No Rust case:** the Rust kit has no dedicated rule for this invariant yet.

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

```blood
namespace app

pub fn stop() -> std.sys.SignalWatcher needs { std.sys.Signals } fails { std.sys.IoError } {
    std.sys.Signals.open([.Int])? // bad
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

> **No Blood case:** a watcher has no form that fires once.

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

```blood
namespace app

pub fn stop() -> std.sys.SignalWatcher needs { std.sys.Signals } fails { std.sys.IoError } {
    std.sys.Signals.open([.Int, .Term])?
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

```blood
namespace app

pub fn stop() -> std.sys.SignalWatcher needs { std.sys.Signals } fails { std.sys.IoError } {
    let both: Vec<std.sys.Signal> = [.Int, .Term]
    std.sys.Signals.open(both)?
}
```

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

> **No Blood case:** one watcher holds every signal that a service stops on, so two files can't share the work.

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

```blood
namespace app

pub fn on_reload() -> std.sys.SignalWatcher needs { std.sys.Signals } fails { std.sys.IoError } {
    std.sys.Signals.open([.Hup])?
}
```
