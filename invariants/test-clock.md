# A test doesn't wait for the real clock

A fixed wait is too short on a busy machine and too long on every other one. Move a fake clock, or wait for the thing itself.

Checked by `no-real-time-wait-in-tests` (TypeScript), `testclock` (Go), `test-clock` (Python), `sleep_in_test` (Blood) and `test-clock` (Rust).

In Blood the clock is a service, so a test that waits for the real one asks for it by name, with `Clock.Live`. The compiler refuses one that doesn't.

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

```py test_main.py
import time

from cache import cache


def test_saves():
    cache.set("a", 1)
    time.sleep(0.05)  # bad
    assert cache.size == 1
```

```blood main_tests.blood
namespace app

fn size() -> u64 { 1 }

test "saves" {
    provide { std.sys.Clock.Live } {
        std.time.sleep(std.time.millis(50)) // bad
        assert size() == 1
    }
}
```

```rs
pub fn size() -> usize {
    1
}

pub fn set(_key: &str) {}

#[cfg(test)]
mod tests {
    use std::time::Duration;

    use super::{set, size};

    #[test]
    fn saves() {
        set("a");
        std::thread::sleep(Duration::from_millis(50)); // bad
        assert_eq!(size(), 1);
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

```py test_main.py
import asyncio

from cache import cache


async def test_expires():
    async def later():
        await asyncio.sleep(0.05)  # bad
        assert cache.is_expired

    await asyncio.gather(later(), cache.run())
```

> **No Blood case:** the standard library has no timer that takes a function.

```rs
pub fn size() -> usize {
    1
}

pub fn set(_key: &str) {}

#[cfg(test)]
mod tests {
    use std::time::Duration;

    use super::size;

    #[tokio::test]
    async fn expires() {
        let later = tokio::spawn(async {
            tokio::time::sleep(Duration::from_millis(50)).await; // bad
            assert_eq!(size(), 1);
        });
        later.await.unwrap();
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

> **No Python case:** the standard library has no ticker.

> **No Blood case:** the standard library has no ticker.

> **No Rust case:** the first tick of `tokio::time::interval` comes at once, and nobody sleeps with it.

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

```py test_main.py
import time

from cache import cache


def test_expires():
    turns = 0
    while turns < 5:
        time.sleep(0.01)  # bad
        turns += 1
    assert cache.size == 0
```

```blood main_tests.blood
namespace app

fn is_ready() -> bool { true }

test "waits a fixed time" {
    provide { std.sys.Clock.Live } {
        for _ in 0..5 { std.time.sleep(std.time.millis(10)) } // bad
        assert is_ready()
    }
}
```

```rs
pub fn size() -> usize {
    1
}

pub fn set(_key: &str) {}

#[cfg(test)]
mod tests {
    use std::time::Duration;

    use super::size;

    #[tokio::test]
    async fn expires() {
        let mut turns = 0;
        while turns < 5 {
            tokio::time::sleep(Duration::from_millis(10)).await; // bad
            turns += 1;
        }
        assert_eq!(size(), 0);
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

```py test_main.py
import time

from cache import cache


def test_expires():
    start = time.monotonic()
    while time.monotonic() - start < 0.05:
        time.sleep(0.01)  # bad
    assert cache.size == 0
```

```blood main_tests.blood
namespace app

test "waits for a time of day" {
    provide { std.sys.Clock.Live } {
        let end = std.sys.Clock.now() + 50_000_000
        while std.sys.Clock.now() < end { std.time.sleep(std.time.millis(10)) } // bad
        assert std.sys.Clock.now() >= end
    }
}
```

```rs
pub fn size() -> usize {
    1
}

pub fn set(_key: &str) {}

#[cfg(test)]
mod tests {
    use std::time::{Duration, Instant};

    use super::size;

    #[tokio::test]
    async fn expires() {
        let start = Instant::now();
        while start.elapsed() < Duration::from_millis(50) {
            tokio::time::sleep(Duration::from_millis(10)).await; // bad
        }
        assert_eq!(size(), 0);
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

```py test_main.py
import time

from cache import cache, rows


def test_expires():
    for row in rows:
        if row.is_last:
            break
        cache.set(row.key, row.value)
        time.sleep(0.05)  # bad
        assert cache.size == 1
```

```blood main_tests.blood
namespace app

fn size() -> u64 { 1 }

test "saves each row" {
    provide { std.sys.Clock.Live } {
        for row in [1u64, 2u64] {
            std.time.sleep(std.time.millis(50)) // bad
            assert size() <= row
        }
    }
}
```

```rs
pub fn size() -> usize {
    1
}

pub fn set(_key: &str) {}

#[cfg(test)]
mod tests {
    use std::time::Duration;

    use super::{set, size};

    #[tokio::test]
    async fn expires() {
        for (key, is_last) in [("a", false), ("b", true)] {
            if is_last {
                break;
            }
            set(key);
            tokio::time::sleep(Duration::from_millis(50)).await; // bad
            assert_eq!(size(), 1);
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

```py test_main.py
import time

from poll import calls, stop


def test_stays_quiet_after_a_stop():
    stop()
    time.sleep(0.05)
    assert calls == []
```

```blood main_tests.blood
namespace app

fn calls() -> u64 { 0 }

fn stop() {}

test "stays quiet after a stop" {
    provide { std.sys.Clock.Live } {
        stop()
        std.time.sleep(std.time.millis(50)) // reported
        assert calls() == 0
    }
}
```

> **Blood differs:** its own linter reports every real pause in a test, since a test clock can stand in for each.

```rs
pub fn stop() {}

pub fn calls() -> usize {
    0
}

#[cfg(test)]
mod tests {
    use std::time::Duration;

    use super::{calls, stop};

    #[tokio::test]
    async fn stays_quiet_after_a_stop() {
        stop();
        tokio::time::sleep(Duration::from_millis(50)).await;
        assert_eq!(calls(), 0);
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

```py test_main.py
import asyncio

import pytest

from cache import cache


@pytest.mark.looptime
async def test_expires():
    await asyncio.sleep(3600)
    assert cache.is_expired
```

```blood main_tests.blood
namespace app

fn is_old(since: u64) -> bool needs { std.sys.Clock } { std.sys.Clock.now() - since >= 3_600_000_000_000 }

test "expires" {
    provide { std.sys.Clock.Test } {
        let since = std.sys.Clock.now()
        std.sys.Clock.Test.advance(std.time.seconds(3600))
        assert is_old(since)
    }
}
```

```rs
pub fn size() -> usize {
    1
}

pub fn set(_key: &str) {}

#[cfg(test)]
mod tests {
    use std::time::Duration;

    use super::size;

    #[tokio::test(start_paused = true)]
    async fn expires() {
        tokio::time::sleep(Duration::from_secs(3600)).await;
        assert_eq!(size(), 1);
    }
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

```py test_main.py
import asyncio

from server import ready


async def test_starts():
    first = asyncio.create_task(ready())
    late = asyncio.create_task(asyncio.sleep(5))
    done, _ = await asyncio.wait([first, late], return_when=asyncio.FIRST_COMPLETED)
    assert first in done
```

```blood main_tests.blood
namespace app

fn load() -> u64 { 1 }

test "is quick" {
    provide { std.sys.Clock.Live } {
        let start = std.sys.Clock.now()
        assert load() == 1
        assert std.sys.Clock.now() - start < 1_000_000_000
    }
}
```

```rs
pub async fn ready() -> bool {
    true
}

#[cfg(test)]
mod tests {
    use std::time::Duration;

    use super::ready;

    #[tokio::test]
    async fn starts() {
        tokio::select! {
            is_up = ready() => assert!(is_up),
            () = tokio::time::sleep(Duration::from_secs(5)) => panic!("not ready"),
        }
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

```py test_main.py
import asyncio

from server import ready


async def test_starts():
    while not await ready():
        await asyncio.sleep(0.01)
    assert await ready()
```

```blood main_tests.blood
namespace app

fn is_ready() -> bool { true }

test "polls" {
    provide { std.sys.Clock.Live } {
        while !is_ready() { std.time.sleep(std.time.millis(10)) } // reported
        assert is_ready()
    }
}
```

> **Blood differs:** its own linter reports every real pause in a test, since a test clock can stand in for each.

```rs
pub async fn ready() -> bool {
    true
}

#[cfg(test)]
mod tests {
    use std::time::Duration;

    use super::ready;

    #[tokio::test]
    async fn starts() {
        while !ready().await {
            tokio::time::sleep(Duration::from_millis(10)).await;
        }
        assert!(ready().await);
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

```py test_main.py
import asyncio

from server import ready


async def test_starts():
    is_up = False
    while not is_up:
        is_up = await ready()
        await asyncio.sleep(0.01)
    assert is_up
```

> **No Blood case:** it reports this pause like the one above.

```rs
pub async fn ready() -> bool {
    true
}

#[cfg(test)]
mod tests {
    use std::time::Duration;

    use super::ready;

    #[tokio::test]
    async fn starts() {
        let mut is_up = false;
        while !is_up {
            is_up = ready().await;
            tokio::time::sleep(Duration::from_millis(10)).await;
        }
        assert!(is_up);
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

```py test_main.py
import time

from server import load


def test_starts():
    for _ in range(50):
        state = load()
        if state == "ready":
            return
        time.sleep(0.01)
    raise AssertionError("not ready")
```

```blood main_tests.blood
namespace app

fn is_ready() -> bool { true }

test "tries" {
    provide { std.sys.Clock.Live } {
        for _ in 0..50 {
            if is_ready() { break }
            std.time.sleep(std.time.millis(10)) // reported
        }
        assert is_ready()
    }
}
```

> **Blood differs:** its own linter reports every real pause in a test, since a test clock can stand in for each.

```rs
pub fn load() -> &'static str {
    "ready"
}

#[cfg(test)]
mod tests {
    use std::time::Duration;

    use super::load;

    #[tokio::test]
    async fn starts() {
        for _ in 0..50 {
            let state = load();
            if state == "ready" {
                return;
            }
            tokio::time::sleep(Duration::from_millis(10)).await;
        }
        panic!("not ready");
    }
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

```py test_main.py
import asyncio

from server import load, run


async def test_stays_under_the_limit():
    most = 0

    async def sample():
        nonlocal most
        while True:
            most = max(most, load())
            await asyncio.sleep(0.01)

    sampler = asyncio.create_task(sample())
    await run()
    sampler.cancel()
    assert most < 5
```

> **No Blood case:** the standard library has no ticker.

```rs
pub fn load() -> u64 {
    1
}

pub async fn run() {}

#[cfg(test)]
mod tests {
    use std::sync::Arc;
    use std::sync::atomic::{AtomicU64, Ordering};
    use std::time::Duration;

    use super::{load, run};

    #[tokio::test]
    async fn stays_under_the_limit() {
        let most = Arc::new(AtomicU64::new(0));
        let seen = Arc::clone(&most);
        let sampler = tokio::spawn(async move {
            loop {
                seen.fetch_max(load(), Ordering::Relaxed);
                tokio::time::sleep(Duration::from_millis(10)).await;
            }
        });
        run().await;
        sampler.abort();
        assert!(most.load(Ordering::Relaxed) < 5);
    }
}
```
