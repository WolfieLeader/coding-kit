# AES-GCM never uses a nonce twice

Two messages under one key and one nonce give away the difference between them, and with it the key that proves who wrote a message.

Checked by `no-weak-crypto` (TypeScript), `G407` (Go) and `weak-crypto` (Blood).

> **No Python case:** its kit has no rule to compare yet.

> **No Rust case:** the Rust kit has no dedicated rule for this invariant yet.

## Bad: the same nonce each time

```ts
import { createCipheriv } from "node:crypto";

export function seal(key: Buffer, text: string) {
  const cipher = createCipheriv("aes-256-gcm", key, Buffer.alloc(12)); // bad
  return Buffer.concat([cipher.update(text, "utf8"), cipher.final(), cipher.getAuthTag()]);
}
```

```go
package seal

import "crypto/cipher"

func seal(gcm cipher.AEAD, text []byte) []byte {
	return gcm.Seal(nil, make([]byte, gcm.NonceSize()), text, nil) // bad
}
```

```blood
namespace app

pub fn seal(key: [u8], plain: [u8]) -> std.bytes.Bytes fails { std.crypto.AeadError } {
    let out = std.bytes.Bytes.new()
    std.crypto.aes_gcm_seal(key, [0u8; 12], [], plain, mut out)? // bad
    out
}
```

## Good: a new one for each message

```ts
import { createCipheriv, randomBytes } from "node:crypto";

export function seal(key: Buffer, text: string) {
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, nonce);
  return Buffer.concat([nonce, cipher.update(text, "utf8"), cipher.final(), cipher.getAuthTag()]);
}
```

```go
package seal

import (
	"crypto/aes"
	"crypto/cipher"
	"fmt"
)

func seal(key, text []byte) ([]byte, error) {
	block, err := aes.NewCipher(key)
	if err != nil {
		return nil, fmt.Errorf("seal: %w", err)
	}
	gcm, err := cipher.NewGCMWithRandomNonce(block)
	if err != nil {
		return nil, fmt.Errorf("seal: %w", err)
	}
	return gcm.Seal(nil, nil, text, nil), nil // reported
}
```

> **Go differs:** `G407` takes the `nil` that `NewGCMWithRandomNonce` asks for as a fixed nonce. Say so in a `//nolint:gosec` comment.

```blood
namespace app

pub fn seal(key: [u8], plain: [u8]) -> std.bytes.Bytes needs { std.sys.Random } fails { std.crypto.AeadError, std.os.Errno } {
    let nonce = std.sys.Random.bytes(12)?
    let out = std.bytes.Bytes.new()
    std.crypto.aes_gcm_seal(key, nonce, [], plain, mut out)?
    out
}
```

## Look-alike: the nonce that came with the message

```ts
import { createDecipheriv } from "node:crypto";

export function open(key: Buffer, sealed: Buffer) {
  const cipher = createDecipheriv("aes-256-gcm", key, sealed.subarray(0, 12), { authTagLength: 16 });
  cipher.setAuthTag(sealed.subarray(-16));
  return Buffer.concat([cipher.update(sealed.subarray(12, -16)), cipher.final()]);
}
```

```go
package seal

import "crypto/cipher"

func open(gcm cipher.AEAD, sealed []byte) ([]byte, error) {
	size := gcm.NonceSize()
	return gcm.Open(nil, sealed[:size], sealed[size:], nil)
}
```

```blood
namespace app

pub fn open(key: [u8], nonce: [u8], sealed: [u8]) -> std.bytes.Bytes fails { std.crypto.AeadError } {
    let out = std.bytes.Bytes.new()
    std.crypto.aes_gcm_open(key, nonce, [], sealed, mut out)?
    out
}
```
