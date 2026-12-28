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

Reports hardcoded, zeroed, module-level or repeated nonces and IVs passed to `AESGCM.encrypt`, `ChaCha20Poly1305.encrypt`, `AESCCM.encrypt`, `AES.new(..., nonce=...)` and cipher modes such as `modes.GCM(nonce)`. Decryption calls (`decrypt`) are left out.

Test files are left out.
