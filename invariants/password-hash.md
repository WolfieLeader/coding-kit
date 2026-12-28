# A password gets a slow hash

SHA-256 is made to be fast. With a leaked table, one graphics card tries billions of passwords a second against it.

Checked by `no-weak-crypto` (TypeScript), `passwordhash` (Go), `password-hash` (Python), `weak-crypto` (Blood) and `password-hash` (Rust).

## Bad: SHA-256 of a password

```ts
import { createHash } from "node:crypto";

export function hash(password: string) {
  return createHash("sha256").update(password).digest("hex"); // bad
}
```

```go
package accounts

import "crypto/sha256"

func hash(password string) [32]byte {
	return sha256.Sum256([]byte(password)) // bad
}
```

```blood
namespace app

pub fn hash(password: std.Redacted<str>) -> [u8; 32] {
    let bytes = std.bytes.of_str(password.expose())
    std.crypto.sha256(bytes.view_of()) // bad
}
```

```py
import hashlib


def hash_password(password: str) -> str:
    return hashlib.sha256(password.encode()).hexdigest()  # bad
```

```rs
use sha2::Sha256;

pub fn hash_password(password: &str) -> [u8; 32] {
    Sha256::digest(password.as_bytes()) // bad
}
```

## Good: a hash that is slow on purpose

```ts
import { randomBytes, scryptSync } from "node:crypto";

export function hash(password: string) {
  const salt = randomBytes(16);
  return Buffer.concat([salt, scryptSync(password, salt, 32)]);
}
```

```go
package accounts

import (
	"fmt"

	"golang.org/x/crypto/bcrypt"
)

func hash(password string) ([]byte, error) {
	sum, err := bcrypt.GenerateFromPassword([]byte(password), bcrypt.DefaultCost)
	if err != nil {
		return nil, fmt.Errorf("hash password: %w", err)
	}
	return sum, nil
}
```

```blood
namespace app

pub fn hash(password: std.Redacted<str>, salt: [u8]) -> Vec<u8> fails { std.crypto.Argon2Error } {
    let bytes = std.bytes.of_str(password.expose())
    std.crypto.argon2id(bytes.view_of(), salt, 19_456, 2, 1, 32)?
}
```

```py
import hashlib
import os


def hash_password(password: str) -> bytes:
    salt = os.urandom(16)
    return salt + hashlib.scrypt(password.encode(), salt=salt, n=16384, r=8, p=1)
```

```rs
use argon2::{Argon2, Error};

pub fn hash_password(password: &str, salt: &str) -> Result<String, Error> {
    Argon2::default().hash_password(password.as_bytes(), salt)
}
```

## Look-alike: a token that nobody can guess

```ts
import { createHash } from "node:crypto";

export function hashToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}
```

```go
package accounts

import "crypto/sha256"

func hashToken(token string) [32]byte {
	return sha256.Sum256([]byte(token))
}
```

```blood
namespace app

pub fn hash_token(token: str) -> [u8; 32] {
    let bytes = std.bytes.of_str(token)
    std.crypto.sha256(bytes.view_of())
}
```

```py
import hashlib


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()
```

```rs
use sha2::Sha256;

pub fn hash_token(token: &str) -> [u8; 32] {
    Sha256::digest(token.as_bytes())
}
```
