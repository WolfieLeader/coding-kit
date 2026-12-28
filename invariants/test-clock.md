# A test doesn't wait for the real clock

A fixed wait is too short on a busy machine and too long on every other one. Move a fake clock, or wait for the thing itself.

Checked by `no-real-time-wait-in-tests` (TypeScript) and `testclock` (Go).

> **No Python case:** its kit has no rule to compare yet.

> **No Blood case:** the clock is a service, so a test that waits for the real one has to ask for it by name.

> **No Rust case:** the Rust kit has no dedicated rule for this invariant yet.

## Bad: a sleep before the check

```ts main.test.ts
import { setTimeout } from "node:timers/promises";
import { expect, it } from "vitest";
import { cache } from "./cache.ts";

it("saves", async () => {
  cache.set("a", 1);
  await setTimeout(50); // bad
  expect(cache.size).toBe(1);
});
```

```go main_test.go
package cache

import (
	"testing"
	"time"
)

func size() int { return 0 }

func TestSaves(t *testing.T) {
	<-time.After(50 * time.Millisecond) // bad
	if size() != 1 {
		t.Fatal("not saved")
	}
}
```

## Bad: a wait, and then the check in the timer's own function

```ts main.test.ts
import { expect, it } from "vitest";
import { cache } from "./cache.ts";

it("expires", () =>
  new Promise<void>((resolve, reject) => {
    setTimeout(() => (cache.size === 0 ? resolve() : reject(new Error("not expired"))), 50); // bad
  }));
```

```go main_test.go
package cache

import (
	"testing"
	"time"
)

func size() int { return 0 }

func TestExpires(t *testing.T) {
	expired := make(chan bool)
	go func() {
		<-time.After(50 * time.Millisecond) // bad
		expired <- size() == 0
	}()
	if !<-expired {
		t.Fatal("not expired")
	}
}
```

## Bad: a ticker as the sleep

```ts main.test.ts
import { expect, it } from "vitest";
import { cache } from "./cache.ts";

it("expires", async () => {
  await new Promise((resolve) => setInterval(resolve, 50)); // bad
  expect(cache.size).toBe(0);
});
```

```go main_test.go
package cache

import (
	"testing"
	"time"
)

func size() int { return 0 }

func TestExpires(t *testing.T) {
	<-time.NewTicker(50 * time.Millisecond).C // bad
	if size() != 0 {
		t.Fatal("not expired")
	}
}
```

## Bad: a loop that only counts its sleeps

```ts main.test.ts
import { setTimeout } from "node:timers/promises";
import { expect, it } from "vitest";
import { cache } from "./cache.ts";

it("expires", async () => {
  let turns = 0;
  while (turns < 5) {
    await setTimeout(10); // bad
    turns += 1;
  }
  expect(cache.size).toBe(0);
});
```

```go main_test.go
package cache

import (
	"testing"
	"time"
)

func size() int { return 0 }

func TestExpires(t *testing.T) {
	turns := 0
	for turns < 5 {
		<-time.After(10 * time.Millisecond) // bad
		turns++
	}
	if size() != 0 {
		t.Fatal("not expired")
	}
}
```

## Bad: a loop that waits for a time of day

```ts main.test.ts
import { setTimeout } from "node:timers/promises";
import { expect, it } from "vitest";
import { cache } from "./cache.ts";

it("expires", async () => {
  const start = Date.now();
  while (Date.now() - start < 50) {
    await setTimeout(10); // bad
  }
  expect(cache.size).toBe(0);
});
```

```go main_test.go
package cache

import (
	"testing"
	"time"
)

func size() int { return 0 }

func TestExpires(t *testing.T) {
	start := time.Now()
	for time.Since(start) < 50*time.Millisecond {
		<-time.After(10 * time.Millisecond) // bad
	}
	if size() != 0 {
		t.Fatal("not expired")
	}
}
```

## Bad: a sleep for each row of a table

```ts main.test.ts
import { setTimeout } from "node:timers/promises";
import { expect, it } from "vitest";
import { cache, rows } from "./cache.ts";

it("expires", async () => {
  for (const row of rows) {
    if (row.isLast) break;
    cache.set(row.key, row.value);
    await setTimeout(50); // bad
    expect(cache.size).toBe(1);
  }
});
```

```go main_test.go
package cache

import (
	"testing"
	"time"
)

type row struct {
	key    string
	isLast bool
}

func set(string) error { return nil }
func size() int        { return 0 }

func TestExpires(t *testing.T) {
	for _, r := range []row{{key: "a"}, {key: "b", isLast: true}} {
		if r.isLast {
			break
		}
		if err := set(r.key); err != nil {
			t.Error(err)
			return
		}
		<-time.After(50 * time.Millisecond) // bad
		if size() != 0 {
			t.Error("not expired")
		}
	}
}
```

## Look-alike: a wait that shows that nothing came

```ts main.test.ts
import { setTimeout } from "node:timers/promises";
import { expect, it } from "vitest";
import { calls, stop } from "./poll.ts";

it("stays quiet after a stop", async () => {
  stop();
  await setTimeout(50);
  expect(calls).toHaveLength(0);
});
```

```go main_test.go
package poll

import (
	"testing"
	"time"
)

func stop()      {}
func calls() int { return 0 }

func TestStaysQuiet(t *testing.T) {
	stop()
	time.Sleep(50 * time.Millisecond)
	if calls() != 0 {
		t.Fatal("polled after the stop")
	}
}
```

## Good: a fake clock

```ts main.test.ts
import { expect, it, vi } from "vitest";
import { cache } from "./cache.ts";

it("expires", async () => {
  vi.useFakeTimers();
  setTimeout(() => cache.clear(), 50);
  await vi.advanceTimersByTimeAsync(50);
  expect(cache.size).toBe(0);
});
```

```go main_test.go
package cache

import (
	"testing"
	"testing/synctest"
	"time"
)

func size() int { return 0 }

func TestExpires(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		<-time.After(time.Hour)
		if size() != 0 {
			t.Fatal("not expired")
		}
	})
}
```

## Look-alike: a deadline on something that should be quick

```ts main.test.ts
import { expect, it } from "vitest";
import { ready } from "./server.ts";

it("starts", async () => {
  const late = new Promise((_, reject) => setTimeout(() => reject(new Error("not ready")), 5000));
  expect(await Promise.race([ready(), late])).toBe(true);
});
```

```go main_test.go
package server

import (
	"testing"
	"time"
)

func ready() <-chan bool { return make(chan bool) }

func TestStarts(t *testing.T) {
	select {
	case <-ready():
	case <-time.After(5 * time.Second):
		t.Fatal("not ready")
	}
}
```

## Look-alike: a short pause between two looks at a condition

```ts main.test.ts
import { setTimeout } from "node:timers/promises";
import { expect, it } from "vitest";
import { ready } from "./server.ts";

it("starts", async () => {
  while (!(await ready())) {
    await setTimeout(10);
  }
  expect(await ready()).toBe(true);
});
```

```go main_test.go
package server

import (
	"testing"
	"time"
)

func ready() bool { return true }

func TestStarts(t *testing.T) {
	for !ready() {
		<-time.After(10 * time.Millisecond)
	}
	if !ready() {
		t.Fatal("not ready")
	}
}
```

## Look-alike: a loop that asks again until the answer is yes

```ts main.test.ts
import { setTimeout } from "node:timers/promises";
import { expect, it } from "vitest";
import { ready } from "./server.ts";

it("starts", async () => {
  let isUp = false;
  while (!isUp) {
    isUp = await ready();
    await setTimeout(10);
  }
  expect(isUp).toBe(true);
});
```

```go main_test.go
package server

import (
	"testing"
	"time"
)

func ready() bool { return true }

func TestStarts(t *testing.T) {
	isUp := false
	for !isUp {
		isUp = ready()
		<-time.After(10 * time.Millisecond)
	}
	if !isUp {
		t.Fatal("not ready")
	}
}
```

## Look-alike: a number of tries, and a way out

```ts main.test.ts
import { setTimeout } from "node:timers/promises";
import { expect, it } from "vitest";
import { load } from "./server.ts";

async function loaded(): Promise<string> {
  for (let i = 0; i < 50; i += 1) {
    const state = await load();
    if (state === "ready") return state;
    await setTimeout(10);
  }
  throw new Error("not ready");
}

it("starts", async () => {
  expect(await loaded()).toBe("ready");
});
```

```go main_test.go
package server

import (
	"testing"
	"time"
)

func load() (string, error) { return "ready", nil }

func TestStarts(t *testing.T) {
	for range 50 {
		state, err := load()
		if err == nil && state == "ready" {
			return
		}
		<-time.After(10 * time.Millisecond)
	}
	t.Fatal("not ready")
}
```

## Look-alike: a ticker that samples while the work runs

```ts main.test.ts
import { expect, it } from "vitest";
import { load, run } from "./server.ts";

it("stays under the limit", async () => {
  let most = 0;
  const sampler = setInterval(() => (most = Math.max(most, load())), 10);
  await run();
  clearInterval(sampler);
  expect(most).toBeLessThan(5);
});
```

```go main_test.go
package server

import (
	"testing"
	"time"
)

func load() int { return 1 }
func run()      {}

func TestLimit(t *testing.T) {
	done := make(chan struct{})
	go func() {
		defer close(done)
		run()
	}()
	ticker := time.NewTicker(10 * time.Millisecond)
	defer ticker.Stop()
	for {
		select {
		case <-done:
			return
		case <-ticker.C:
			if load() > 5 {
				t.Fatal("over the limit")
			}
		}
	}
}
```
