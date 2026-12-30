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

Reports a nonce or IV that is written in the code, made of zeros, a `const` or `static`, or used for two messages. A second message counts in a loop too, unless only one of the two calls can run. It reads:

- `encrypt`, `encrypt_in_place` and `encrypt_in_place_detached` of the RustCrypto AEADs, also as `Aead::encrypt(&cipher, nonce, text)`
- `seal_in_place_append_tag` and `seal_in_place_separate_tag` of a `LessSafeKey` of `ring`
- `encrypt` and `encrypt_aead` of `openssl::symm`
- a fixed IV in `Aes256CbcEnc::new(key, iv)` or `ChaCha20::new(key, nonce)`

A nonce that something writes to first (`fill_bytes(&mut nonce)`, `nonce[11] = count`) passes, and so do decryption, RSA and test code.
