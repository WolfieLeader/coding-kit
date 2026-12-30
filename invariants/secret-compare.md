# A secret is compared in constant time

`===` and `==` stop at the first character that differs, so the time they take tells an attacker how much of a guess was right. Compare with `crypto.timingSafeEqual`, `subtle.ConstantTimeCompare`, or the `eq_str` of a `std.Redacted`.

Checked by `no-plain-secret-compare` (TypeScript), `secretequal` (Go), `secret-compare` (Python), `secret-type` (Blood) and `secret-compare` (Rust).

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

```blood
namespace app

pub fn is_allowed(api_key: std.Redacted<str>, given: str) -> bool {
    api_key.expose() == given // bad
}
```

```py
def allowed(api_key: str, stored: str) -> bool:
    return api_key == stored  # bad
```

```rs
pub fn allowed(api_key: &str, stored: &str) -> bool {
    api_key == stored // bad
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

```blood
namespace app

pub struct Config { password: std.Redacted<str> }

pub fn is_wrong(password: std.Redacted<str>, config: Config) -> bool {
    password.expose() != config.password.expose() // bad
}
```

```py
from dataclasses import dataclass


@dataclass
class Config:
    password: str


def wrong(password: str, config: Config) -> bool:
    return password != config.password  # bad
```

```rs
pub struct Config {
    pub password: String,
}

pub fn wrong(password: &str, config: &Config) -> bool {
    password != config.password // bad
}
```

## Bad: a webhook signature against the HMAC we computed

> **Blood differs:** `secret-type` knows a secret by its `std.Redacted`, and `hmac_sha256` gives plain bytes.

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

```blood
namespace app

pub fn is_signed(body: [u8], key: [u8], header: str) -> bool {
    let expected = std.enc.hex_str(std.crypto.hmac_sha256(key, body))
    header == expected // bad
}
```

```py
import hashlib
import hmac


def verify(body: bytes, header: str, key: bytes) -> bool:
    expected = hmac.new(key, body, hashlib.sha256).hexdigest()
    return header == expected  # bad
```

```rs
use hmac::Hmac;
use sha2::Sha256;

pub fn verify(body: &[u8], key: &[u8], header: &str) -> bool {
    let Ok(mut mac) = Hmac::<Sha256>::new_from_slice(key) else {
        return false;
    };
    mac.update(body);
    let expected = hex::encode(mac.finalize());
    header == expected // bad
}
```

## Bad: a signature against the HMAC that a helper computed

> **TypeScript differs:** `no-plain-secret-compare` follows an HMAC through one function, and not out of a helper.
>
> **Python differs:** `secret-compare` follows an HMAC through one function, and not out of a helper.
>
> **Blood differs:** `secret-type` knows a secret by its `std.Redacted`, and `hmac_sha256` gives plain bytes.
>
> **Rust differs:** `secret-compare` follows an HMAC through one function, and not out of a helper.

```ts
import { createHmac } from "node:crypto";

function sign(body: string, key: string): string {
  return createHmac("sha256", key).update(body).digest("hex");
}

export function verify(body: string, header: string, key: string): boolean {
  return header === sign(body, key); // bad
}
```

```go
package auth

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
)

func sign(body, key []byte) string {
	mac := hmac.New(sha256.New, key)
	mac.Write(body)
	return hex.EncodeToString(mac.Sum(nil))
}

func verify(body, key []byte, header string) bool {
	expected := sign(body, key)
	return header == expected // bad
}
```

```py
import hashlib
import hmac


def sign(body: bytes, key: bytes) -> str:
    return hmac.new(key, body, hashlib.sha256).hexdigest()


def verify(body: bytes, header: str, key: bytes) -> bool:
    return header == sign(body, key)  # bad
```

```blood
namespace app

fn sign(body: [u8], key: [u8]) -> str {
    std.enc.hex_str(std.crypto.hmac_sha256(key, body))
}

pub fn is_signed(body: [u8], key: [u8], header: str) -> bool {
    header == sign(body, key) // bad
}
```

```rs
use hmac::Hmac;
use sha2::Sha256;

fn sign(body: &[u8], key: &[u8]) -> Option<String> {
    let mut mac = Hmac::<Sha256>::new_from_slice(key).ok()?;
    mac.update(body);
    Some(hex::encode(mac.finalize()))
}

pub fn verify(body: &[u8], key: &[u8], header: &str) -> bool {
    let Some(expected) = sign(body, key) else {
        return false;
    };
    header == expected // bad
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

```blood
namespace app

pub fn is_allowed(move api_key: std.Redacted<Vec<u8>>, given: Vec<u8>) -> bool {
    api_key.into_inner() == given // bad
}
```

```py
def allowed(api_key: bytes, stored: bytes) -> bool:
    return api_key == stored  # bad
```

```rs
pub fn allowed(api_key: &[u8], stored: &[u8]) -> bool {
    api_key == stored // bad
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

```blood
namespace app

pub fn is_allowed(req: http.Request, session_token: std.Redacted<str>) -> bool {
    (req.header("authorization") ?? "") == "Bearer ${session_token.expose()}" // bad
}
```

```py
from fastapi import Request


def allowed(request: Request, session_token: str) -> bool:
    return request.headers.get("authorization") == session_token  # bad
```

```rs
use http::Request;

pub fn allowed(req: &Request<()>, session_token: &str) -> bool {
    req.headers()
        .get("authorization")
        .and_then(|v| v.to_str().ok())
        == Some(session_token) // bad
}
```

## Bad: a one-time code

```ts
export const isRight = (otpCode: string, stored: string) => otpCode === stored; // bad
export const mayReset = (resetCode: string, stored: string) => resetCode === stored; // bad
export const opens = (passcode: string, stored: string) => passcode === stored; // bad
export const recovers = (recoveryCode: string, stored: string) => recoveryCode === stored; // bad
export const isTotp = (totpCode: string, stored: string) => totpCode === stored; // bad
export const isSecond = (twoFactorCode: string, stored: string) => twoFactorCode === stored; // bad
export const isOnce = (oneTimeCode: string, stored: string) => oneTimeCode === stored; // bad
```

```go
package auth

func isRight(otpCode, stored string) bool { return otpCode == stored } // bad

func mayReset(resetCode, stored string) bool { return resetCode == stored } // bad

func opens(passcode, stored string) bool { return passcode == stored } // bad

func recovers(recoveryCode, stored string) bool { return recoveryCode == stored } // bad

func isTotp(totpCode, stored string) bool { return totpCode == stored } // bad

func isSecond(twoFactorCode, stored string) bool { return twoFactorCode == stored } // bad

func isOnce(oneTimeCode, stored string) bool { return oneTimeCode == stored } // bad
```

```blood
namespace app

pub fn is_right(otp_code: str, given: str) -> bool { otp_code == given } // bad

pub fn may_reset(reset_code: str, given: str) -> bool { reset_code == given } // bad

pub fn opens(passcode: std.Redacted<str>, given: str) -> bool { passcode.expose() == given } // bad

pub fn recovers(recovery_code: str, given: str) -> bool { recovery_code == given } // bad

pub fn is_totp(totp_code: str, given: str) -> bool { totp_code == given } // bad

pub fn is_second(two_factor_code: str, given: str) -> bool { two_factor_code == given } // bad

pub fn is_once(one_time_code: str, given: str) -> bool { one_time_code == given } // bad
```

```py
def is_right(otp_code: str, stored: str) -> bool:
    return otp_code == stored  # bad


def may_reset(reset_code: str, stored: str) -> bool:
    return reset_code == stored  # bad


def opens(passcode: str, stored: str) -> bool:
    return passcode == stored  # bad


def recovers(recovery_code: str, stored: str) -> bool:
    return recovery_code == stored  # bad


def is_totp(totp_code: str, stored: str) -> bool:
    return totp_code == stored  # bad


def is_second(two_factor_code: str, stored: str) -> bool:
    return two_factor_code == stored  # bad


def is_once(one_time_code: str, stored: str) -> bool:
    return one_time_code == stored  # bad
```

```rs
pub fn is_right(otp_code: &str, stored: &str) -> bool {
    otp_code == stored // bad
}

pub fn may_reset(reset_code: &str, stored: &str) -> bool {
    reset_code == stored // bad
}

pub fn opens(passcode: &str, stored: &str) -> bool {
    passcode == stored // bad
}

pub fn recovers(recovery_code: &str, stored: &str) -> bool {
    recovery_code == stored // bad
}

pub fn is_totp(totp_code: &str, stored: &str) -> bool {
    totp_code == stored // bad
}

pub fn is_second(two_factor_code: &str, stored: &str) -> bool {
    two_factor_code == stored // bad
}

pub fn is_once(one_time_code: &str, stored: &str) -> bool {
    one_time_code == stored // bad
}
```

## Bad: the second of two secrets

```ts
export const allowed = (apiKey2: string, given: string) => apiKey2 === given; // bad
```

```go
package auth

func allowed(apiKey2, given string) bool {
	return apiKey2 == given // bad
}
```

```blood
namespace app

pub fn is_allowed(api_key2: str, given: str) -> bool { api_key2 == given } // bad
```

```py
def allowed(api_key2: str, given: str) -> bool:
    return api_key2 == given  # bad
```

```rs
pub fn allowed(api_key2: &str, given: &str) -> bool {
    api_key2 == given // bad
}
```

## Bad: the stored hash of a password

```ts
export const allowed = (passwordHash: string, given: string) => passwordHash === given; // bad
```

```go
package auth

func allowed(passwordHash, given string) bool {
	return passwordHash == given // bad
}
```

```blood
namespace app

pub fn is_allowed(password_hash: std.Redacted<str>, given: str) -> bool {
    password_hash.expose() == given // bad
}
```

```py
def allowed(password_hash: str, given: str) -> bool:
    return password_hash == given  # bad
```

```rs
pub fn allowed(password_hash: &str, given: &str) -> bool {
    password_hash == given // bad
}
```

## Bad: the hash of a password, a PIN or a code, as plain text

> **Blood differs:** `secret-type` doesn't go by the name of a hash: a row holds `password_hash: str`, to give it to `std.crypto`. As a `std.Redacted`, it is reported, as in the case above.

```ts
export const isPassword = (passwordHash: string, given: string) => passwordHash === given; // bad
export const isPin = (pinHash: string, given: string) => pinHash === given; // bad
export const isCode = (otpHash: string, given: string) => otpHash === given; // bad
```

```go
package auth

func isPassword(passwordHash, given string) bool { return passwordHash == given } // bad

func isPin(pinHash, given string) bool { return pinHash == given } // bad

func isCode(otpHash, given string) bool { return otpHash == given } // bad
```

```blood
namespace app

pub fn is_password(password_hash: str, given: str) -> bool { password_hash == given } // bad

pub fn is_pin(pin_hash: str, given: str) -> bool { pin_hash == given } // bad

pub fn is_code(otp_hash: str, given: str) -> bool { otp_hash == given } // bad
```

```py
def is_password(password_hash: str, given: str) -> bool:
    return password_hash == given  # bad


def is_pin(pin_hash: str, given: str) -> bool:
    return pin_hash == given  # bad


def is_code(otp_hash: str, given: str) -> bool:
    return otp_hash == given  # bad
```

```rs
pub fn is_password(password_hash: &str, given: &str) -> bool {
    password_hash == given // bad
}

pub fn is_pin(pin_hash: &str, given: &str) -> bool {
    pin_hash == given // bad
}

pub fn is_code(otp_hash: &str, given: &str) -> bool {
    otp_hash == given // bad
}
```

## Bad: a private key or an access key

```ts
export const isKey = (privateKey: string, given: string) => privateKey === given; // bad
export const isAccess = (accessKey: string, given: string) => accessKey === given; // bad
```

```go
package auth

func isKey(privateKey, given string) bool { return privateKey == given } // bad

func isAccess(accessKey, given string) bool { return accessKey == given } // bad
```

```blood
namespace app

pub fn is_key(private_key: str, given: str) -> bool { private_key == given } // bad

pub fn is_access(access_key: str, given: str) -> bool { access_key == given } // bad
```

```py
def is_key(private_key: str, given: str) -> bool:
    return private_key == given  # bad


def is_access(access_key: str, given: str) -> bool:
    return access_key == given  # bad
```

```rs
pub fn is_key(private_key: &str, given: &str) -> bool {
    private_key == given // bad
}

pub fn is_access(access_key: &str, given: &str) -> bool {
    access_key == given // bad
}
```

## Bad: a guess looked for in a list of secrets

```ts
export const isKnown = (tokens: string[], given: string) => tokens.includes(given); // bad
export const isOne = (token: string, given: string) => [token].includes(given); // bad
export const isFirst = (secrets: string[], given: string) => secrets[0] === given; // bad
```

```go
package auth

import (
	"net/http"
	"slices"
)

func isKnown(r *http.Request, tokens []string) bool {
	return slices.Contains(tokens, r.PathValue("token")) // bad
}

func isOne(r *http.Request, token string) bool {
	return slices.Contains([]string{token}, r.PathValue("token")) // bad
}

func isFirst(secrets []string, given string) bool {
	return secrets[0] == given // bad
}
```

```blood
namespace app

pub fn is_one(known: Vec<str>, token: std.Redacted<str>) -> bool {
    known.contains(token.expose()) // bad
}

pub fn is_known(token: std.Redacted<str>, old: std.Redacted<str>, given: str) -> bool {
    let tokens: Vec<str> = [token.expose().to_owned(), old.expose().to_owned()]
    tokens.contains(given) // bad
}
```

```py
def is_known(tokens: list[str], given: str) -> bool:
    return given in tokens  # bad


def is_one(token: str, given: str) -> bool:
    return given in [token]  # bad


def is_first(secrets: list[str], given: str) -> bool:
    return secrets[0] == given  # bad
```

```rs
pub fn is_known(tokens: &[String], given: &String) -> bool {
    tokens.contains(given) // bad
}

pub fn is_one(token: &str, given: &str) -> bool {
    [token].contains(&given) // bad
}

pub fn is_first(secrets: &[String], given: &str) -> bool {
    secrets[0] == given // bad
}
```

## Bad: a guess in a `switch`

> **No Blood case:** an arm of `match` takes a fixed text, and a name there is a new variable.

```ts
export function isKey(apiKey: string, given: string): boolean {
  switch (apiKey) {
    case given: // bad
      return true;
    default:
      return false;
  }
}
```

```go
package auth

func isKey(apiKey, given string) bool {
	switch apiKey {
	case given: // bad
		return true
	default:
		return false
	}
}
```

```py
def is_key(api_key: str, given: str) -> bool:
    match api_key:
        case value if value == given:  # bad
            return True
        case _:
            return False
```

```rs
pub fn is_key(api_key: &str, given: &str) -> bool {
    match api_key {
        value if value == given => true, // bad
        _ => false,
    }
}
```

## Bad: a secret compared in a production detector type

```ts
export class FakeDetector {
  check(apiKey: string, stored: string): boolean {
    return apiKey === stored; // bad
  }
}
```

```go
package auth

type FakeDetector struct{}

func (FakeDetector) check(apiKey, stored string) bool {
	return apiKey == stored // bad
}
```

```blood
namespace app

pub struct FakeDetector {}

pub fn check(_: FakeDetector, api_key: std.Redacted<str>, given: str) -> bool {
    api_key.expose() == given // bad
}
```

```py
class FakeDetector:
    def check(self, api_key: str, stored: str) -> bool:
        return api_key == stored  # bad
```

```rs
pub struct FakeDetector;

impl FakeDetector {
    pub fn check(&self, api_key: &str, stored: &str) -> bool {
        api_key == stored // bad
    }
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

```blood
namespace app

pub fn is_allowed(token: std.Redacted<str>, given: str) -> bool { token.eq_str(given) }
```

```py
import hmac


def allowed(token: bytes, stored: bytes) -> bool:
    return hmac.compare_digest(token, stored)
```

```rs
use subtle::ConstantTimeEq as _;

pub fn allowed(token: &[u8], stored: &[u8]) -> bool {
    bool::from(token.ct_eq(stored))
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

```blood
namespace app

pub fn is_missing(token: std.Redacted<str>) -> bool { token.expose() == "" || token.expose().len() == 0 }
```

```py
def missing(token: str | None) -> bool:
    return token is None or token == ""
```

```rs
pub fn missing(token: Option<&str>) -> bool {
    token.is_none() || token == Some("")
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

```blood
namespace app

pub struct Form { password: std.Redacted<str>, password_confirm: std.Redacted<str> }

pub fn is_match(form: Form) -> bool { form.password.expose() == form.password_confirm.expose() }
```

```py
from dataclasses import dataclass


@dataclass
class Form:
    password: str
    password_confirm: str


def matches(form: Form) -> bool:
    return form.password == form.password_confirm
```

```rs
pub struct Form {
    pub password: String,
    pub password_confirm: String,
}

pub fn matches(form: &Form) -> bool {
    form.password == form.password_confirm
}
```

## Look-alike: a new password in two numbered fields

```ts
export const matches = (password1: string, password2: string) => password1 === password2;
```

```go
package auth

func matches(password1, password2 string) bool {
	return password1 == password2
}
```

```blood
namespace app

pub struct Form { password1: std.Redacted<str>, password2: std.Redacted<str> }

pub fn is_match(form: Form) -> bool { form.password1.expose() == form.password2.expose() }
```

```py
def matches(password1: str, password2: str) -> bool:
    return password1 == password2
```

```rs
pub fn matches(password1: &str, password2: &str) -> bool {
    password1 == password2
}
```

## Look-alike: which of two comes first

```ts
export const isBefore = (token: string, other: string) => token.localeCompare(other) < 0;
```

```go
package auth

import (
	"net/http"
	"strings"
)

func isBefore(_ *http.Request, token, other string) bool {
	return strings.Compare(token, other) < 0
}
```

```blood
namespace app

pub fn is_before(token: std.Redacted<str>, other: str) -> bool { token.expose() < other }
```

```py
def is_before(token: str, other: str) -> bool:
    return token < other
```

```rs
pub fn is_before(token: &str, other: &str) -> bool {
    token < other
}
```

## Look-alike: a lookup by the hash of a set

```ts
export const isKnown = (tokens: Set<string>, given: string) => tokens.has(given);
```

```go
package auth

import "net/http"

func isKnown(r *http.Request, tokens map[string]bool) bool {
	return tokens[r.PathValue("token")]
}
```

```blood
namespace app

pub fn is_known(tokens: Set<str>, token: std.Redacted<str>) -> bool { tokens.contains(token.expose()) }
```

```py
def is_known(tokens: set[str], given: str) -> bool:
    return given in tokens
```

```rs
use std::collections::HashSet;

pub fn is_known(tokens: &HashSet<String>, given: &str) -> bool {
    tokens.contains(given)
}
```

## Look-alike: a code that opens nothing

```ts
export const isSame = (statusCode: string, countryCode: string, given: string) =>
  statusCode === given || countryCode === given;
```

```go
package auth

func isSame(statusCode, countryCode, given string) bool {
	return statusCode == given || countryCode == given
}
```

```blood
namespace app

pub fn is_same(status_code: str, country_code: str, given: str) -> bool { status_code == given || country_code == given }
```

```py
def is_same(status_code: str, country_code: str, given: str) -> bool:
    return status_code == given or country_code == given
```

```rs
pub fn is_same(status_code: &str, country_code: &str, given: &str) -> bool {
    status_code == given || country_code == given
}
```

## Look-alike: a pagination cursor

> **No Blood case:** a cursor is no `std.Redacted`, and nothing else is reported.

```ts
export const done = (nextPageToken: string, last: string) => nextPageToken === last;
```

```go
package page

func done(nextPageToken, last string) bool {
	return nextPageToken == last
}
```

```py
def done(next_page_token: str, last: str) -> bool:
    return next_page_token == last
```

```rs
pub fn done(next_page_token: &str, last: &str) -> bool {
    next_page_token == last
}
```

## Look-alike: a word of a text

> **No TypeScript case:** `token === wanted` is as likely to compare a secret there, and the file doesn't say.
>
> **No Python case:** `token == wanted` is as likely to compare a secret there, and the file doesn't say.
>
> **No Rust case:** `token == wanted` is as likely to compare a secret there, and the file doesn't say.
>
> **No Blood case:** a word is no `std.Redacted`.

```go
package search

func matches(term, token string) bool {
	return term == token
}
```

## Look-alike: the words of a text in a list

> **No Blood case:** a word is no `std.Redacted`.

```ts
export function hasWord(text: string, word: string): boolean {
  const tokens = text.split(" ");
  return tokens.includes(word) || tokens[0] === word;
}
```

```go
package search

import (
	"net/http"
	"slices"
	"strings"
)

func hasWord(r *http.Request, word string) bool {
	tokens := strings.Fields(r.URL.Query().Get("q"))
	return slices.Contains(tokens, word) || tokens[0] == word
}
```

```py
def has_word(text: str, word: str) -> bool:
    tokens = text.split(" ")
    return word in tokens or tokens[0] == word
```

```rs
pub fn has_word(text: &str, word: &str) -> bool {
    let tokens: Vec<&str> = text.split(' ').collect();
    tokens.contains(&word) || tokens[0] == word
}
```

## Look-alike: the name of a secret looked for in a list

> **No Blood case:** a name is no `std.Redacted`.

```ts
export const isSet = (secrets: string[], secretName: string) => secrets.includes(secretName);
export const isPicked = (selectedTokens: string[], tokenId: string) => selectedTokens.includes(tokenId);
```

```go
package vault

import (
	"net/http"
	"slices"
)

func isSet(_ *http.Request, secrets []string, secretName string) bool {
	return slices.Contains(secrets, secretName)
}

func isPicked(_ *http.Request, selectedTokens []string, tokenID string) bool {
	return slices.Contains(selectedTokens, tokenID)
}
```

```py
def is_set(secrets: list[str], secret_name: str) -> bool:
    return secret_name in secrets


def is_picked(selected_tokens: list[str], token_id: str) -> bool:
    return token_id in selected_tokens
```

```rs
pub fn is_set(secrets: &[String], secret_name: &String) -> bool {
    secrets.contains(secret_name)
}

pub fn is_picked(selected_tokens: &[String], token_id: &String) -> bool {
    selected_tokens.contains(token_id)
}
```

## Look-alike: the name or kind of a secret

> **No Blood case:** the kind of a secret is no `std.Redacted`.

```ts
export const same = (tokenType: string, wanted: string) => tokenType === wanted;
```

```go
package auth

func same(tokenType, wanted string) bool {
	return tokenType == wanted
}
```

```py
def same(token_type: str, wanted: str) -> bool:
    return token_type == wanted
```

```rs
pub fn same(token_type: &str, wanted: &str) -> bool {
    token_type == wanted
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

```blood
namespace app

pub fn is_unchanged(file: std.Redacted<Vec<u8>>, checksum: str) -> bool {
    std.enc.hex_str(std.crypto.sha256(file.expose().view_of())) == checksum
}
```

```py
import hashlib


def unchanged(data: bytes, checksum: str) -> bool:
    actual = hashlib.sha256(data).hexdigest()
    return actual == checksum
```

```rs
use sha2::Sha256;

pub fn unchanged(data: &[u8], checksum: &str) -> bool {
    let actual = hex::encode(Sha256::digest(data));
    actual == checksum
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

```blood
namespace app

pub struct Row { token: std.Redacted<str> }

pub fn is_rotated(row: Row, current: Row) -> bool { row.token.expose() != current.token.expose() }
```

```py
from dataclasses import dataclass


@dataclass
class Row:
    token: str


def rotated(row: Row, current: Row) -> bool:
    return row.token != current.token
```

```rs
pub struct Row {
    pub token: String,
}

pub fn rotated(row: &Row, current: &Row) -> bool {
    row.token != current.token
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

```blood
namespace app

pub struct Session { refresh_token: std.Redacted<str>, access_token: std.Redacted<str> }

pub fn has_changed(next: Session, old: Session) -> bool {
    next.refresh_token.expose() != old.refresh_token.expose() || next.access_token.expose() != old.access_token.expose()
}
```

```py
from dataclasses import dataclass


@dataclass
class Session:
    refresh_token: str
    access_token: str


def changed(next_session: Session, old: Session) -> bool:
    return (
        next_session.refresh_token != old.refresh_token
        or next_session.access_token != old.access_token
    )
```

```rs
pub struct Session {
    pub refresh_token: String,
    pub access_token: String,
}

pub fn changed(next: &Session, old: &Session) -> bool {
    next.refresh_token != old.refresh_token || next.access_token != old.access_token
}
```
