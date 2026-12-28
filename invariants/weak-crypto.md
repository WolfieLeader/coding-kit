# A broken hash guards nothing

Anyone can make two texts with one MD5 or SHA-1. And a login code has six digits, so whoever reads its fast hash in the database tries all of them in a second. Hash a code with HMAC and a key that isn't in the database.

Checked by `no-weak-crypto` (TypeScript), `G401` (Go), `S324` (Python), `weak-crypto` (Blood) and `clippy::disallowed_types` (Rust).

## Bad: MD5 of a login code

```ts
import { createHash } from "node:crypto";

export const hashOtp = (otp: string) => createHash("md5").update(otp).digest("hex"); // bad
export const hashPasscode = (passcode: string) => createHash("md5").update(passcode).digest("hex"); // bad
export const hashReset = (resetCode: string) => createHash("md5").update(resetCode).digest("hex"); // bad
export const hashVerification = (verificationCode: string) => createHash("md5").update(verificationCode).digest("hex"); // bad
export const hashTwoFactor = (twoFactorCode: string) => createHash("sha1").update(twoFactorCode).digest("hex"); // bad
export const hashOneTime = (oneTimeCode: string) => createHash("sha1").update(oneTimeCode).digest("hex"); // bad
```

```go
package login

import (
	"crypto/md5"
	"crypto/sha1"
)

func hashOTP(otp string) [16]byte                       { return md5.Sum([]byte(otp)) }              // bad
func hashPasscode(passcode string) [16]byte             { return md5.Sum([]byte(passcode)) }         // bad
func hashReset(resetCode string) [16]byte               { return md5.Sum([]byte(resetCode)) }        // bad
func hashVerification(verificationCode string) [16]byte { return md5.Sum([]byte(verificationCode)) } // bad
func hashTwoFactor(twoFactorCode string) [20]byte       { return sha1.Sum([]byte(twoFactorCode)) }   // bad
func hashOneTime(oneTimeCode string) [20]byte           { return sha1.Sum([]byte(oneTimeCode)) }     // bad
```

```py
import hashlib


def hash_otp(otp: str) -> str:
    return hashlib.md5(otp.encode()).hexdigest()  # bad


def hash_passcode(passcode: str) -> str:
    return hashlib.md5(passcode.encode()).hexdigest()  # bad


def hash_reset(reset_code: str) -> str:
    return hashlib.md5(reset_code.encode()).hexdigest()  # bad


def hash_verification(verification_code: str) -> str:
    return hashlib.new("md5", verification_code.encode()).hexdigest()  # bad


def hash_two_factor(two_factor_code: str) -> str:
    return hashlib.sha1(two_factor_code.encode()).hexdigest()  # bad


def hash_one_time(one_time_code: str) -> str:
    return hashlib.new("sha1", one_time_code.encode()).hexdigest()  # bad
```

```blood
namespace app

pub fn hash_otp(otp: [u8]) -> [u8; 16] { std.crypto.md5(otp) } // bad

pub fn hash_passcode(passcode: [u8]) -> [u8; 16] { std.crypto.md5(passcode) } // bad

pub fn hash_reset(reset_code: [u8]) -> [u8; 16] { std.crypto.md5(reset_code) } // bad

pub fn hash_verification(verification_code: [u8]) -> [u8; 16] { std.crypto.md5(verification_code) } // bad

pub fn hash_two_factor(two_factor_code: [u8]) -> [u8; 20] { std.crypto.sha1(two_factor_code) } // bad

pub fn hash_one_time(one_time_code: [u8]) -> [u8; 20] { std.crypto.sha1(one_time_code) } // bad
```

```rs
pub fn hash_otp(otp: &[u8]) -> [u8; 16] { md5::Md5::digest(otp) } // bad
pub fn hash_passcode(passcode: &[u8]) -> [u8; 16] { md5::Md5::digest(passcode) } // bad
pub fn hash_reset(reset_code: &[u8]) -> [u8; 16] { md5::Md5::digest(reset_code) } // bad
pub fn hash_verification(verification_code: &[u8]) -> [u8; 16] { md5::Md5::digest(verification_code) } // bad
pub fn hash_two_factor(two_factor_code: &[u8]) -> [u8; 20] { sha1::Sha1::digest(two_factor_code) } // bad
pub fn hash_one_time(one_time_code: &[u8]) -> [u8; 20] { sha1::Sha1::digest(one_time_code) } // bad
```

## Good: HMAC-SHA-256 with a key

```ts
import { createHmac } from "node:crypto";

export const hashOtp = (key: Buffer, otp: string) => createHmac("sha256", key).update(otp).digest("hex");
```

```go
package login

import (
	"crypto/hmac"
	"crypto/sha256"
)

func hashOTP(key []byte, otp string) []byte {
	mac := hmac.New(sha256.New, key)
	mac.Write([]byte(otp))

	return mac.Sum(nil)
}
```

```py
import hmac


def hash_otp(key: bytes, otp: str) -> bytes:
    return hmac.digest(key, otp.encode(), "sha256")
```

```blood
namespace app

pub fn hash_otp(key: [u8], otp: [u8]) -> [u8; 32] { std.crypto.hmac_sha256(key, otp) }
```

```rs
pub fn hash_otp(key: &[u8], otp: &[u8]) -> Result<[u8; 32], String> {
    let mut mac = hmac::Hmac::<sha2::Sha256>::new_from_slice(key)?;
    mac.update(otp);
    Ok(mac.finalize())
}
```

## Look-alike: a code that opens nothing

> **Go differs:** `G401` reports each MD5 and SHA-1, whatever it hashes. A cache key loses nothing to SHA-256, or to `hash/maphash`.

> **Python differs:** `S324` reports each MD5 and SHA-1 that doesn't say `usedforsecurity=False`, whatever it hashes.

> **Rust differs:** `clippy::disallowed_types` bans MD5 and SHA-1 everywhere, whatever they hash. Use SHA-256 or a non-cryptographic hash for cache keys.

```ts
import { createHash } from "node:crypto";

export const pageKey = (statusCode: string) => createHash("md5").update(statusCode).digest("hex");
export const areaKey = (zipCode: string) => createHash("md5").update(zipCode).digest("hex");
```

```go
package cache

import "crypto/md5"

func pageKey(statusCode string) [16]byte { return md5.Sum([]byte(statusCode)) } // reported
func areaKey(zipCode string) [16]byte    { return md5.Sum([]byte(zipCode)) }    // reported
```

```py
import hashlib


def page_key(status_code: str) -> str:
    return hashlib.md5(status_code.encode()).hexdigest()  # reported


def area_key(zip_code: str) -> str:
    return hashlib.md5(zip_code.encode(), usedforsecurity=False).hexdigest()
```

```blood
namespace app

pub fn page_key(status_code: [u8]) -> [u8; 16] { std.crypto.md5(status_code) }

pub fn area_key(zip_code: [u8]) -> [u8; 16] { std.crypto.md5(zip_code) }
```

```rs
pub fn page_key(status_code: &[u8]) -> [u8; 16] { md5::Md5::digest(status_code) } // reported
pub fn area_key(zip_code: &[u8]) -> [u8; 16] { md5::Md5::digest(zip_code) } // reported
```
