# password-hash

Hash passwords with Argon2, scrypt, bcrypt or PBKDF2, not SHA-256.

**Severity:** 🔴 Critical · **Stack:** Security · **Runs:** Outside tests

## Why

Fast cryptographic hashes like SHA-256 and BLAKE3 are designed for throughput. With a leaked database table, one graphics card can try billions of passwords a second against them.

## ❌ Bad

```rust
use sha2::Sha256;

pub fn hash_password(password: &str) -> [u8; 32] {
    Sha256::digest(password.as_bytes())
}
```

```rust
pub fn hash_pin(user_pin: &str) -> blake3::Hash {
    blake3::hash(user_pin.as_bytes())
}
```

## ✅ Good

```rust
use argon2::{Argon2, Error};

pub fn hash_password(password: &str, salt: &str) -> Result<String, Error> {
    Argon2::default().hash_password(password.as_bytes(), salt)
}
```

```rust
use sha2::Sha256;

pub fn hash_token(token: &str) -> [u8; 32] {
    Sha256::digest(token.as_bytes())
}
```

## Details

Reports a password, passphrase, PIN or passcode that goes into MD5, SHA-1, SHA-2, SHA-3, BLAKE2 or BLAKE3, straight, through a variable, or mixed with a salt. It reads the RustCrypto crates, `blake3`, `md5`, `ring::digest` and `openssl`.

These pass:

- a digest that then goes into Argon2, scrypt, bcrypt or PBKDF2, or into `ct_eq` beside another digest
- a random token, a file or a cache key
- a password that belongs to the program, such as `db_password`
- a lookup in Pwned Passwords, in a function or type that has `pwned` in its name or that calls its address, and a login protocol that sends a challenge (`nonce`, `scramble`)
- test code
