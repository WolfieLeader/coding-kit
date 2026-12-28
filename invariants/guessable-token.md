# A token comes from the system's secure random source

A fast generator is a formula: from a few of its numbers, anyone can work out the next ones, and so the next reset link.

Checked by `no-restricted-properties` (TypeScript), `G404` (Go), `guessable-token` (Python), `weak-crypto` (Blood) and `guessable-token` (Rust).

## Bad: a reset token from a fast generator

```ts
export const resetToken = () => Math.random().toString(36).slice(2); // bad
```

```go
package token

import (
	"math/rand/v2"
	"strconv"
)

func resetToken() string {
	return strconv.FormatUint(rand.Uint64(), 36) // bad
}
```

```py
import random


def reset_token() -> str:
    return str(random.random())  # bad
```

```blood
namespace app

pub fn reset_token(now: u64) -> str {
    let rng = std.rand.seeded(now) // bad
    "${rng.next()}"
}
```

```rs
pub fn reset_token() -> String {
    format!("{:x}", fastrand::u128(..)) // bad
}
```

## Good: a secure one

```ts
export const resetToken = () => crypto.randomUUID();
```

```go
package token

import "crypto/rand"

func resetToken() string { return rand.Text() }
```

```py
import secrets


def reset_token() -> str:
    return secrets.token_urlsafe()
```

```blood
namespace app

pub fn reset_token() -> Vec<u8> needs { std.sys.Random } fails { std.os.Errno } { std.sys.Random.bytes(32)? }
```

```rs
pub fn reset_token() -> [u8; 32] {
    rand::random()
}
```

## Look-alike: a wait of random length

```ts
export const jitter = (ms: number, random: () => number) => ms * (1 + random());
```

```go
package token

import "time"

func jitter(wait time.Duration, random func() float64) time.Duration {
	return wait + time.Duration(random()*float64(wait))
}
```

```py
import random


def jitter(wait: float) -> float:
    return wait * (1 + random.random())
```

```blood
namespace app

pub fn jitter(ms: u64, mut rng: std.rand.Rng) -> u64 { ms + rng.below(100) }
```

```rs
pub fn jitter(wait: u64) -> u64 {
    wait + fastrand::u64(..100)
}
```
