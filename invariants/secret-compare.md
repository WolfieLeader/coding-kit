# A secret is compared in constant time

`===` and `==` stop at the first character that differs, so the time they take tells an attacker how much of a guess was right. Compare with `crypto.timingSafeEqual` or `subtle.ConstantTimeCompare`.

Checked by `no-plain-secret-compare` (TypeScript) and `secretequal` (Go).

> **No Blood case:** `secret-type` refuses a secret that is plain text, and a `std.Redacted` one has no `==`.

## Bad: a caller's API key

```ts
export const allowed = (apiKey: string, stored: string) => apiKey === stored; // bad
```

```go
package auth

func allowed(apiKey, stored string) bool {
	return apiKey == stored // bad
}
```

## Bad: a caller's password

```ts
export const wrong = (password: string, config: { password: string }) => password !== config.password; // bad
```

```go
package auth

type config struct{ Password string }

func wrong(password string, c config) bool {
	return password != c.Password // bad
}
```

## Bad: a webhook signature against the HMAC we computed

```ts
import { createHmac } from "node:crypto";

export function verify(body: string, header: string, key: string): boolean {
  const expected = createHmac("sha256", key).update(body).digest("hex");
  return header === expected; // bad
}
```

```go
package auth

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
)

func verify(body, key []byte, header string) bool {
	mac := hmac.New(sha256.New, key)
	mac.Write(body)
	expected := hex.EncodeToString(mac.Sum(nil))
	return header == expected // bad
}
```

## Bad: the bytes of a secret

```ts
export const allowed = (apiKey: Buffer, stored: Buffer) => apiKey.equals(stored); // bad
```

```go
package auth

import "bytes"

func allowed(apiKey, stored []byte) bool {
	return bytes.Equal(apiKey, stored) // bad
}
```

## Bad: the token that came with a request

```ts
export function allowed(request: Request, sessionToken: string): boolean {
  return request.headers.get("authorization") === sessionToken; // bad
}
```

```go
package auth

import "net/http"

func allowed(r *http.Request, sessionToken string) bool {
	return r.Header.Get("Authorization") == sessionToken // bad
}
```

## Good: a constant-time comparison

```ts
import { timingSafeEqual } from "node:crypto";

export const allowed = (token: Buffer, stored: Buffer) =>
  token.length === stored.length && timingSafeEqual(token, stored);
```

```go
package auth

import "crypto/subtle"

func allowed(token, stored []byte) bool {
	return subtle.ConstantTimeCompare(token, stored) == 1
}
```

## Look-alike: is there a token at all

```ts
export const missing = (token: string | undefined) => token === undefined || token === "";
```

```go
package auth

func missing(token string) bool {
	return token == ""
}
```

## Look-alike: a new password typed twice

```ts
export const matches = (form: { password: string; passwordConfirm: string }) => form.password === form.passwordConfirm;
```

```go
package auth

type form struct{ Password, PasswordConfirm string }

func matches(f form) bool {
	return f.Password == f.PasswordConfirm
}
```

## Look-alike: a pagination cursor

```ts
export const done = (nextPageToken: string, last: string) => nextPageToken === last;
```

```go
package page

func done(nextPageToken, last string) bool {
	return nextPageToken == last
}
```

## Look-alike: a word of a text

> **No TypeScript case:** `token === wanted` is as likely to compare a secret there, and the file doesn't say.

```go
package search

func matches(term, token string) bool {
	return term == token
}
```

## Look-alike: the name or kind of a secret

```ts
export const same = (tokenType: string, wanted: string) => tokenType === wanted;
```

```go
package auth

func same(tokenType, wanted string) bool {
	return tokenType == wanted
}
```

## Look-alike: a checksum that anyone can compute

```ts
import { createHash } from "node:crypto";

export function unchanged(file: string, checksum: string): boolean {
  const actual = createHash("sha256").update(file).digest("hex");
  return actual === checksum;
}
```

```go
package file

import (
	"crypto/sha256"
	"encoding/hex"
)

func unchanged(file []byte, checksum string) bool {
	sum := sha256.Sum256(file)
	return hex.EncodeToString(sum[:]) == checksum
}
```

## Look-alike: did our own stored token change

```ts
type Row = { token: string };
export const rotated = (row: Row, current: Row) => row.token !== current.token;
```

```go
package auth

type row struct{ Token string }

func rotated(row, current row) bool {
	return row.Token != current.Token
}
```

## Look-alike: did anything change

```ts
type Session = { refreshToken: string; accessToken: string };

export const changed = (next: Session, old: Session) =>
  next.refreshToken !== old.refreshToken || next.accessToken !== old.accessToken;
```

```go
package auth

type session struct{ RefreshToken, AccessToken string }

func changed(next, old session) bool {
	return next.RefreshToken != old.RefreshToken || next.AccessToken != old.AccessToken
}
```
