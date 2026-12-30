# cipher-nonce

Use a fresh random nonce for every AEAD encryption.

**Severity:** 🔴 Critical · **Stack:** Security · **Runs:** Outside tests

## Why

Encrypting two messages under the same key and nonce leaks the XOR of their plaintexts and, in GCM or Poly1305, lets an attacker recover the authentication key and forge messages.

## ❌ Bad

```python
from cryptography.hazmat.primitives.ciphers.aead import AESGCM


def seal(key: bytes, text: bytes) -> bytes:
    return AESGCM(key).encrypt(b"\x00" * 12, text, None)
```

```python
from cryptography.hazmat.primitives.ciphers.aead import ChaCha20Poly1305


def seal(key: bytes, text: bytes) -> bytes:
    nonce = b"fixed-nonce!"
    return ChaCha20Poly1305(key).encrypt(nonce, text, None)
```

## ✅ Good

```python
import os

from cryptography.hazmat.primitives.ciphers.aead import AESGCM


def seal(key: bytes, text: bytes) -> bytes:
    nonce = os.urandom(12)
    return nonce + AESGCM(key).encrypt(nonce, text, None)
```

```python
from cryptography.hazmat.primitives.ciphers.aead import AESGCM


def open_box(key: bytes, sealed: bytes) -> bytes:
    return AESGCM(key).decrypt(sealed[:12], sealed[12:], None)
```

## Details

Reports a nonce or IV that is written in the code, made of zeros, made once for a module, or used for two messages. A second message counts in a loop too, unless only one of the two calls can run. It reads:

- `AESGCM`, `AESCCM`, `AESOCB3` and `ChaCha20Poly1305`, also behind a type (`box: AESGCM`), and cipher modes such as `modes.GCM(nonce)`, of `cryptography`
- `AES.new(key, mode, nonce)` and `ChaCha20.new` of PyCryptodome
- `SecretBox.encrypt(text, nonce)` of PyNaCl

Decryption is left out, and so are test files and a `CTR(...)` that is no cipher mode, such as a click-through rate.
