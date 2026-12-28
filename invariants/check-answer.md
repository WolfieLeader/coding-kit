# Someone reads the answer of every check

A check only protects us when the code stops on a no. Alone on its line, it compares two values and changes nothing.

Checked by `no-dropped-check` (TypeScript), `droppedcheck` (Go) and `dropped-check` or `unused_pure_result` (Blood).

> **No Python case:** ty's `unused-coroutine` reports a check that nobody awaited, and nothing reports a dropped answer yet.

> **No Rust case:** the Rust kit has no dedicated rule for this invariant yet.

## Bad: the signature is compared, and the code goes on

```ts
import { timingSafeEqual } from "node:crypto";

import { ship } from "./orders.ts";

export function handle(sent: Buffer, wanted: Buffer) {
  timingSafeEqual(sent, wanted); // bad
  ship();
}
```

```go
package hooks

import "crypto/hmac"

func handle(sent, wanted []byte, ship func()) {
	hmac.Equal(sent, wanted) // bad
	ship()
}
```

```blood
namespace app

pub fn handle(sent: [u8], wanted: [u8]) -> http.Response {
    std.crypto.ct_eq(sent, wanted) // bad
    http.Response.no_content()
}
```

## Good: a no stops it

```ts
import { timingSafeEqual } from "node:crypto";

import { ship } from "./orders.ts";

export function handle(sent: Buffer, wanted: Buffer) {
  if (!timingSafeEqual(sent, wanted)) return;
  ship();
}
```

```go
package hooks

import "crypto/hmac"

func handle(sent, wanted []byte, ship func()) {
	if !hmac.Equal(sent, wanted) {
		return
	}
	ship()
}
```

```blood
namespace app

pub fn handle(sent: [u8], wanted: [u8]) -> http.Response {
    if !std.crypto.ct_eq(sent, wanted) { return http.Response.status(401) }
    http.Response.no_content()
}
```

## Look-alike: the answer goes to the caller

```ts
import { timingSafeEqual } from "node:crypto";

export function isOurs(sent: Buffer, wanted: Buffer) {
  return timingSafeEqual(sent, wanted);
}
```

```go
package hooks

import "crypto/hmac"

func isOurs(sent, wanted []byte) bool {
	return hmac.Equal(sent, wanted)
}
```

```blood
namespace app

pub fn is_ours(sent: [u8], wanted: [u8]) -> bool { std.crypto.ct_eq(sent, wanted) }
```
