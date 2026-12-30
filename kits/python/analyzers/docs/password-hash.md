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

Reports a password, passphrase, PIN or passcode that goes into MD5, SHA-1, SHA-2, SHA-3, BLAKE2 or BLAKE3, straight, through a variable, or mixed with a salt.

These pass:

- a digest that then goes into Argon2, scrypt, bcrypt or PBKDF2, also through an object of `argon2`, `pwdlib` or `passlib`: `PasswordHasher().hash(digest)`
- a random token, a file or a cache key
- a password that belongs to the program, such as `db_password`
- SHA-1 for a lookup in Pwned Passwords
- test files
