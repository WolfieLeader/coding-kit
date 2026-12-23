# Someone reads the answer of every check

A check only protects us when the code stops on a no. Alone on its line, it compares two values and changes nothing.

Checked by `no-dropped-check` (TypeScript) and `droppedcheck` (Go).

> **No Blood case:** its kit has no rule to compare yet.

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
