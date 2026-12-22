# A test doesn't wait for the real clock

A fixed wait is too short on a busy machine and too long on every other one. Move a fake clock, or wait for the thing itself.

Checked by `no-real-time-wait-in-tests` (TypeScript) and `testclock` (Go).

## Bad: a sleep before the check

```ts main.test.ts
import { setTimeout } from "node:timers/promises";
import { expect, it } from "vitest";
import { cache } from "./cache.ts";

it("expires", async () => {
  await setTimeout(50); // bad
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
	<-time.After(50 * time.Millisecond) // bad
	if size() != 0 {
		t.Fatal("not expired")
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

## Look-alike: a ticker that samples while the test runs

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

func TestLimit(t *testing.T) {
	ticker := time.NewTicker(10 * time.Millisecond)
	defer ticker.Stop()
	for range 5 {
		<-ticker.C
		if load() > 5 {
			t.Fatal("over the limit")
		}
	}
}
```
