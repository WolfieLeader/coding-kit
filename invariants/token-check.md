# A token is believed after its signature is checked

The middle part of a JSON Web Token is plain text that anyone can write. Only the signature says that we wrote it.

Checked by `require-token-checks` (TypeScript), `tokencheck` (Go), `token-check` (Python), `token-expiry` (Blood) and `token-check` (Rust).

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

```py
import jwt


def user_of(token: str) -> str:
    payload = jwt.decode(token, options={"verify_signature": False})  # bad
    return str(payload["sub"])
```

```rs
use jsonwebtoken::Error;

#[derive(Default)]
pub struct Claims {
    pub sub: String,
}

pub fn user_of(token: &str) -> Result<String, Error> {
    let data = jsonwebtoken::dangerous::insecure_decode::<Claims>(token)?; // bad
    Ok(data.claims.sub)
}
```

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

pub fn issue(user: str, key: jwt.SigningKey) -> str needs { crypto.Crypto } fails { jwt.Error } {
    jwt.sign(jwt.Header { alg: .HS256 }, jwt.Claims { sub: .Some(user.clone()) }, key)? // bad
}
```

```py
import jwt


def issue(user_id: str, key: str) -> str:
    return jwt.encode({"sub": user_id}, key, algorithm="HS256")  # bad
```

```rs
use jsonwebtoken::{Algorithm, EncodingKey, Error, Header};

pub struct Claims {
    pub sub: String,
}

pub fn issue(user_id: String, key: &EncodingKey) -> Result<String, Error> {
    jsonwebtoken::encode(&Header::new(Algorithm::HS256), &Claims { sub: user_id }, key) // bad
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

pub fn issue(user: str, now: i64, key: jwt.SigningKey) -> str needs { crypto.Crypto } fails { jwt.Error } {
    let claims = jwt.Claims { sub: .Some(user.clone()), exp: .Some(now + 900) }
    jwt.sign(jwt.Header { alg: .HS256 }, claims, key)?
}

pub fn read(token: str, now: i64, key: jwt.VerifyingKey) -> jwt.Token needs { crypto.Crypto } fails { jwt.Error } {
    jwt.verify(token, key, jwt.Validation.new(.HS256, now))?
}
```

```py
from datetime import UTC, datetime, timedelta

import jwt


def issue(user_id: str, key: str) -> str:
    end = datetime.now(UTC) + timedelta(minutes=15)
    return jwt.encode({"sub": user_id, "exp": end}, key, algorithm="HS256")


def user_of(token: str, key: str) -> str:
    payload = jwt.decode(
        token,
        key,
        algorithms=["HS256"],
        options={"require": ["exp"]},
    )
    return str(payload["sub"])
```

```rs
use jsonwebtoken::{Algorithm, DecodingKey, EncodingKey, Error, Header, Validation};

#[derive(Default)]
pub struct Claims {
    pub sub: String,
    pub exp: usize,
}

pub fn issue(user_id: String, exp: usize, key: &EncodingKey) -> Result<String, Error> {
    jsonwebtoken::encode(
        &Header::new(Algorithm::HS256),
        &Claims { sub: user_id, exp },
        key,
    )
}

pub fn user_of(token: &str, key: &DecodingKey) -> Result<String, Error> {
    let data = jsonwebtoken::decode::<Claims>(token, key, &Validation::new(Algorithm::HS256))?;
    Ok(data.claims.sub)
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

pub fn read(token: str, now: i64, keys: Map<str, jwt.VerifyingKey>) -> jwt.Token needs { crypto.Crypto } fails { jwt.Error, std.NotFound } {
    let name = jwt.peek_header(token)?.kid ?? fail std.NotFound {}
    jwt.verify(token, keys.get_view(name) ?? fail std.NotFound {}, jwt.Validation.new(.HS256, now))?
}
```

```py
import jwt


def user_of(token: str, keys: dict[str, str]) -> str | None:
    unverified = jwt.decode(token, options={"verify_signature": False})
    key = keys.get(str(unverified.get("iss", "")))
    if key is None:
        return None
    payload = jwt.decode(
        token,
        key,
        algorithms=["HS256"],
        options={"require": ["exp"]},
    )
    return str(payload["sub"])
```

```rs
use std::collections::HashMap;

use jsonwebtoken::{Algorithm, DecodingKey, Error, Validation};

#[derive(Default)]
pub struct Claims {
    pub iss: String,
    pub sub: String,
    pub exp: usize,
}

pub fn user_of(token: &str, keys: &HashMap<String, DecodingKey>) -> Result<Option<String>, Error> {
    let unverified = jsonwebtoken::dangerous::insecure_decode::<Claims>(token)?;
    let Some(key) = keys.get(&unverified.claims.iss) else {
        return Ok(None);
    };
    let data = jsonwebtoken::decode::<Claims>(token, key, &Validation::new(Algorithm::HS256))?;
    Ok(Some(data.claims.sub))
}
```
