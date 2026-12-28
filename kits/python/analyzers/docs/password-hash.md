# password-hash

Hash passwords with Argon2, scrypt, bcrypt or PBKDF2, not SHA-256.

**Severity:** 🔴 Critical · **Stack:** Security · **Runs:** Outside tests

## Why

Fast cryptographic hashes like SHA-256 and BLAKE2 are designed for throughput. With a leaked database table, one graphics card can try billions of passwords a second against them.

## ❌ Bad

```python
import hashlib


def hash_password(password: str) -> str:
    return hashlib.sha256(password.encode()).hexdigest()
```

```python
import hashlib


def hash_pin(user_pin: str) -> bytes:
    hasher = hashlib.blake2b()
    hasher.update(user_pin.encode())
    return hasher.digest()
```

## ✅ Good

```python
import hashlib
import os


def hash_password(password: str) -> bytes:
    salt = os.urandom(16)
    return salt + hashlib.scrypt(password.encode(), salt=salt, n=16384, r=8, p=1)
```

```python
import hashlib


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()
```

## Details

Reports hashing a password, passphrase or PIN with `hashlib` fast hashes (`sha256`, `sha512`, `sha3_*`, `blake2b`, `blake2s`, `md5`, `sha1`, `hashlib.new(...)`) or `blake3`. Hashing high-entropy tokens, pre-hashing inside a function that passes the digest into a slow KDF, and database connection passwords (`db_password`) are left out.

Test files are left out.
