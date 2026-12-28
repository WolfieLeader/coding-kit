# A token is believed after its signature is checked

The middle part of a JSON Web Token is plain text that anyone can write. Only the signature says that we wrote it.

Checked by `require-token-checks` (TypeScript), `tokencheck` (Go) and `token-expiry` (Blood).

> **No Python case:** its kit has no rule to compare yet.

> **No Rust case:** the Rust kit has no dedicated rule for this invariant yet.

## Bad: the token is read and nothing is checked

```ts
import { decodeJwt } from "jose";

export function userOf(token: string) {
  return decodeJwt(token).sub; // bad
}
```

```go
package session

import (
	"fmt"

	"github.com/golang-jwt/jwt/v5"
)

func userOf(raw string) (string, error) {
	token, _, err := jwt.NewParser().ParseUnverified(raw, jwt.MapClaims{}) // bad
	if err != nil {
		return "", fmt.Errorf("read token: %w", err)
	}
	return token.Claims.GetSubject()
}
```

> **No Blood case:** its `jwt` package reads only the header of a token without checking it, and never the claims.

## Bad: a token that works forever

```ts
import { SignJWT } from "jose";

export async function issue(userId: string, key: Uint8Array) {
  return await new SignJWT().setProtectedHeader({ alg: "HS256" }).setSubject(userId).sign(key); // bad
}
```

```go
package session

import "github.com/golang-jwt/jwt/v5"

func issue(userID string, key []byte) (string, error) {
	return jwt.NewWithClaims(jwt.SigningMethodHS256, jwt.MapClaims{"sub": userID}).SignedString(key) // bad
}
```

```blood
namespace app

pub fn issue(user: str, key: jwt.SigningKey) -> str fails { jwt.Error } {
    jwt.sign(jwt.Header { alg: .HS256 }, jwt.Claims { sub: .Some(user.clone()) }, key)? // bad
}
```

## Good: checked, and it ends

```ts
import { jwtVerify, SignJWT } from "jose";

export async function issue(userId: string, key: Uint8Array) {
  return await new SignJWT().setProtectedHeader({ alg: "HS256" }).setSubject(userId).setExpirationTime("15m").sign(key);
}

export async function userOf(token: string, key: Uint8Array) {
  const { payload } = await jwtVerify(token, key, { algorithms: ["HS256"], requiredClaims: ["exp"] });
  return payload.sub;
}
```

```go
package session

import (
	"fmt"
	"time"

	"github.com/golang-jwt/jwt/v5"
)

func issue(userID string, key []byte) (string, error) {
	end := jwt.NewNumericDate(time.Now().Add(15 * time.Minute))
	return jwt.NewWithClaims(jwt.SigningMethodHS256, jwt.RegisteredClaims{Subject: userID, ExpiresAt: end}).SignedString(key)
}

func userOf(raw string, key jwt.Keyfunc) (string, error) {
	token, err := jwt.ParseWithClaims(raw, jwt.MapClaims{}, key, jwt.WithValidMethods([]string{"HS256"}))
	if err != nil {
		return "", fmt.Errorf("read token: %w", err)
	}
	return token.Claims.GetSubject()
}
```

```blood
namespace app

pub fn issue(user: str, now: i64, key: jwt.SigningKey) -> str fails { jwt.Error } {
    let claims = jwt.Claims { sub: .Some(user.clone()), exp: .Some(now + 900) }
    jwt.sign(jwt.Header { alg: .HS256 }, claims, key)?
}

pub fn read(token: str, now: i64, key: jwt.VerifyingKey) -> jwt.Token fails { jwt.Error } {
    jwt.verify(token, key, jwt.Validation.new(.HS256, now))?
}
```

## Look-alike: the token says which key checks it

```ts
import { decodeJwt, jwtVerify } from "jose";

export async function userOf(token: string, keys: ReadonlyMap<string, Uint8Array>) {
  const { iss } = decodeJwt(token);
  const key = keys.get(iss ?? "");
  if (!key) return;
  const { payload } = await jwtVerify(token, key, { algorithms: ["HS256"], requiredClaims: ["exp"] });
  return payload.sub;
}
```

```go
package session

import (
	"fmt"

	"github.com/golang-jwt/jwt/v5"
)

func userOf(raw string, keys map[string]jwt.Keyfunc) (string, error) {
	unchecked, _, err := jwt.NewParser().ParseUnverified(raw, jwt.MapClaims{})
	if err != nil {
		return "", fmt.Errorf("read token: %w", err)
	}
	tenant, err := unchecked.Claims.GetSubject()
	if err != nil {
		return "", fmt.Errorf("read tenant: %w", err)
	}
	token, err := jwt.ParseWithClaims(raw, jwt.MapClaims{}, keys[tenant], jwt.WithValidMethods([]string{"HS256"}))
	if err != nil {
		return "", fmt.Errorf("check token: %w", err)
	}
	return token.Claims.GetSubject()
}
```

```blood
namespace app

pub fn read(token: str, now: i64, keys: Map<str, jwt.VerifyingKey>) -> jwt.Token fails { jwt.Error, std.NotFound } {
    let name = jwt.peek_header(token)?.kid ?? fail std.NotFound {}
    jwt.verify(token, keys.get_view(name) ?? fail std.NotFound {}, jwt.Validation.new(.HS256, now))?
}
```
