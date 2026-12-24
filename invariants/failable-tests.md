# A test can fail

A test that checks nothing, or compares two constants, passes whatever the code does. It costs time and says the code works.

Checked by `no-unfailable-test` (TypeScript) and `unfailabletest` (Go).

> **No Blood case:** the kit has no rule for tests yet, and `blood test` passes an empty one.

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

## Bad: a pause where the check should be

```ts main.test.ts
import { test } from "@playwright/test";

test("opens the shop", async ({ page }) => { // bad
  void page.goto("/");
  await page.waitForTimeout(1000);
});
```

> **No Go case:** `testclock` and `forbidigo` report the pause itself.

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
