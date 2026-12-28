# A test can fail

A test that checks nothing, or compares two constants, passes whatever the code does. It costs time and says the code works.

Checked by `no-unfailable-test` (TypeScript), `unfailabletest` (Go), `failable-tests` (Python), `assertless_test` (Blood) and `failable-tests` (Rust).

## Bad: an empty test

```ts main.test.ts
import { it } from "vitest";

it("adds an order", () => {}); // bad
```

```go main_test.go
package order

import "testing"

func TestAdd(t *testing.T) {} // bad
```

```py test_main.py
def test_adds_an_order():  # bad
    pass
```

```blood main_tests.blood
namespace app

test "adds an order" {} // bad
```

```rs
#[cfg(test)]
mod tests {
    #[test]
    fn adds_an_order() {} // bad
}
```

## Bad: a constant compared with a constant

```ts main.test.ts
import { expect, it } from "vitest";
import { DEFAULT_PORT } from "./config.ts";

it("has a port", () => {
  expect(DEFAULT_PORT).toBe(8080); // bad
});
```

```go main_test.go
package order

import "testing"

const defaultPort = 8080

func TestPort(t *testing.T) {
	if defaultPort != 8080 { // bad
		t.Fatal("wrong port")
	}
}
```

```py test_main.py
from config import DEFAULT_PORT


def test_has_a_port():  # bad
    assert DEFAULT_PORT == 8080
```

> **No Blood case:** `blood lint` asks only whether a test checks anything.

```rs
pub const DEFAULT_PORT: u16 = 8080;

#[cfg(test)]
mod tests {
    use super::DEFAULT_PORT;

    #[test]
    fn has_a_port() { // bad
        assert_eq!(DEFAULT_PORT, 8080);
    }
}
```

## Bad: code runs and nothing checks it

```ts main.test.ts
import { it } from "vitest";
import { add } from "./order.ts";

it("adds an order", () => { // bad
  add("book");
});
```

```go main_test.go
package order

import "testing"

func add(string) int { return 1 }

func TestAdd(t *testing.T) { // bad
	add("book")
}
```

> **Go differs:** `go test -race` fails on a data race with no assertion, and most such tests on public code check for a race or a panic on purpose.

```py test_main.py
from orders import add


def test_adds_an_order():  # bad
    add("book")
```

> **Python differs:** most such tests on public code show on purpose that nothing raises: `test_ignores_an_unknown_id`. The code can't say which ones forgot the check.

```blood main_tests.blood
namespace app

fn add(item: str) -> u64 { item.len() }

test "adds an order" { // bad
    let _ = add("book")
}
```

```rs
pub fn add(_item: &str) -> u8 {
    1
}

#[cfg(test)]
mod tests {
    use super::add;

    #[test]
    fn adds_an_order() { // bad
        add("book");
    }
}
```

> **Rust differs:** most such tests on public code show on purpose that nothing panics, or that something compiles.

## Bad: a pause where the check should be

```ts main.test.ts
import { test } from "@playwright/test";

test("opens the shop", async ({ page }) => { // bad
  void page.goto("/");
  await page.waitForTimeout(1000);
});
```

> **No Go case:** `testclock` and `forbidigo` report the pause itself.

```py test_main.py
import time

from shop import open_shop


def test_opens_the_shop():  # bad
    open_shop()
    time.sleep(1)
```

> **No Blood case:** `sleep_in_test` reports the pause itself.

```rs
pub fn open_shop() {}

#[cfg(test)]
mod tests {
    use std::time::Duration;

    use super::open_shop;

    #[test]
    fn opens_the_shop() { // bad
        open_shop();
        std::thread::sleep(Duration::from_secs(1));
    }
}
```

## Good: the result is checked

```ts main.test.ts
import { expect, it } from "vitest";
import { add } from "./order.ts";

it("adds an order", () => {
  expect(add("book")).toBe(1);
});
```

```go main_test.go
package order

import "testing"

func add(string) int { return 1 }

func TestAdd(t *testing.T) {
	if got := add("book"); got != 1 {
		t.Fatalf("add() = %d, want 1", got)
	}
}
```

```py test_main.py
from orders import add


def test_adds_an_order():
    assert add("book") == 1
```

```blood main_tests.blood
namespace app

fn add(item: str) -> u64 { item.len() }

test "adds an order" {
    assert add("book") == 4
}
```

```rs
pub fn add(_item: &str) -> u8 {
    1
}

#[cfg(test)]
mod tests {
    use super::add;

    #[test]
    fn adds_an_order() {
        assert_eq!(add("book"), 1);
    }
}
```

## Look-alike: a helper in the same file checks it

```ts main.test.ts
import { expect, it } from "vitest";
import { add } from "./order.ts";

function adds(item: string): void {
  expect(add(item)).toBe(1);
}

it("adds an order", () => {
  adds("book");
});
```

```go main_test.go
package order

import "testing"

func add(string) int { return 1 }

func adds(t *testing.T, item string) {
	t.Helper()
	if add(item) != 1 {
		t.Fatal("not added")
	}
}

func TestAdd(t *testing.T) {
	adds(t, "book")
}
```

```py test_main.py
from orders import add


def adds(item):
    assert add(item) == 1


def test_adds_an_order():
    adds("book")
```

```blood main_tests.blood
namespace app

fn add(item: str) -> u64 { item.len() }

fn adds(item: str) { assert add(item) == 4 }

test "adds an order" {
    adds("book")
}
```

```rs
pub fn add(_item: &str) -> u8 {
    1
}

#[cfg(test)]
mod tests {
    use super::add;

    fn adds(item: &str) {
        assert_eq!(add(item), 1);
    }

    #[test]
    fn adds_an_order() {
        adds("book");
    }
}
```

## Look-alike: a local value named like an import

```ts main.test.ts
import { expect, it } from "vitest";
import { add, order } from "./order.ts";

it("adds an order", () => {
  const order = add("book");
  expect(order).toBe(1);
});
```

```go main_test.go
package order

import "testing"

const order = 2

func add(string) int { return 1 }

func TestAdd(t *testing.T) {
	order := add("book")
	if order != 1 {
		t.Fatal("not added")
	}
}
```

```py test_main.py
from orders import add, order


def test_adds_an_order():
    order = add("book")
    assert order == 1
```

> **No Blood case:** `assertless_test` reads no names.

```rs
pub fn add(_item: &str) -> u8 {
    1
}

pub fn order() {}

#[cfg(test)]
mod tests {
    use super::{add, order};

    #[test]
    fn adds_an_order() {
        let order = add("book");
        assert_eq!(order, 1);
    }
}
```
