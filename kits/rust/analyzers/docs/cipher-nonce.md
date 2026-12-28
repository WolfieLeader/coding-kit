# cipher-nonce

Use a fresh random nonce for every AEAD encryption.

**Severity:** 🔴 Critical · **Stack:** Security · **Runs:** Outside tests

## Why

Encrypting two messages under the same key and nonce leaks the XOR of their plaintexts and, in GCM or Poly1305, lets an attacker recover the authentication key and forge messages.

## ❌ Bad

```rust
use aes_gcm::aead::Aead as _;
use aes_gcm::{Aes256Gcm, Error, Nonce};

pub fn seal(cipher: &Aes256Gcm, text: &[u8]) -> Result<Vec<u8>, Error> {
    cipher.encrypt(Nonce::from_slice(&[0_u8; 12]), text)
}
```

```rust
use aes_gcm::aead::Aead as _;
use aes_gcm::{Aes256Gcm, Error, Nonce};

pub fn seal(cipher: &Aes256Gcm, text: &[u8]) -> Result<Vec<u8>, Error> {
    let nonce = Nonce::from_slice(b"fixed-nonce!");
    cipher.encrypt(nonce, text)
}
```

## ✅ Good

```rust
use aes_gcm::aead::Aead as _;
use aes_gcm::{Aes256Gcm, Error, Nonce};

pub fn seal(cipher: &Aes256Gcm, text: &[u8]) -> Result<Vec<u8>, Error> {
    let nonce: [u8; 12] = rand::random();
    cipher.encrypt(Nonce::from_slice(&nonce), text)
}
```

```rust
use aes_gcm::aead::Aead as _;
use aes_gcm::{Aes256Gcm, Error, Nonce};

pub fn open(cipher: &Aes256Gcm, sealed: &[u8]) -> Result<Vec<u8>, Error> {
    cipher.decrypt(Nonce::from_slice(&sealed[..12]), &sealed[12..])
}
```

## Details

Reports hardcoded, zeroed, `const`/`static` or repeated nonces passed to `.encrypt`, `.encrypt_in_place`, `.encrypt_in_place_detached` and `.seal_in_place_*`. Nonces overwritten with `fill`/`fill_bytes`/`copy_from_slice` before encryption, decryption calls (`decrypt`), and test code are left out.
