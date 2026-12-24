# A password gets a slow hash

SHA-256 is made to be fast. With a leaked table, one graphics card tries billions of passwords a second against it.

Checked by `no-weak-crypto` (TypeScript) and `passwordhash` (Go).

> **No Blood case:** its kit has no rule to compare yet.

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
