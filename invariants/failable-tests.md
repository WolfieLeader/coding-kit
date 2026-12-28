# A test can fail

A test that checks nothing, or compares two constants, passes whatever the code does. It costs time and says the code works.

Checked by `no-unfailable-test` (TypeScript), `unfailabletest` (Go) and `assertless_test` (Blood).

> **No Python case:** `B015` reports a comparison that no `assert` reads, and its kit has no rule for the rest yet.

> **No Rust case:** the Rust kit has no dedicated rule for this invariant yet.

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

```blood main_tests.blood
namespace app

test "adds an order" {} // bad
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

> **No Blood case:** `blood lint` asks only whether a test checks anything.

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

```blood main_tests.blood
namespace app

fn add(item: str) -> u64 { item.len() }

test "adds an order" { // bad
    let _ = add("book")
}
```

## Bad: a pause where the check should be

```ts main.test.ts
import { test } from "@playwright/test";

test("opens the shop", async ({ page }) => { // bad
  void page.goto("/");
  await page.waitForTimeout(1000);
});
```

> **No Go case:** `testclock` and `forbidigo` report the pause itself.

> **No Blood case:** `sleep_in_test` reports the pause itself.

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

```blood main_tests.blood
namespace app

fn add(item: str) -> u64 { item.len() }

test "adds an order" {
    assert add("book") == 4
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

```blood main_tests.blood
namespace app

fn add(item: str) -> u64 { item.len() }

fn adds(item: str) { assert add(item) == 4 }

test "adds an order" {
    adds("book")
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

> **No Blood case:** `assertless_test` reads no names.
