import textwrap

import pytest
from conftest import Run


def reports(run: Run, code: str, name: str = "main.py") -> list[tuple[int, str]]:
    """Return `(line, rule)` for every report on `code`."""
    _, out, err = run({name: code})
    assert err == []
    return [(int(line.split(":")[1]), line.split(":")[3].strip()) for line in out]


# --- 1. check-answer ---


@pytest.mark.parametrize(
    "code",
    [
        "import hmac\ndef f(a, b):\n    hmac.compare_digest(a, b)\n",
        "import secrets\ndef f(a, b):\n    secrets.compare_digest(a, b)\n",
        "def f(a):\n    is_valid_session(a)\n",
        "def verify_signature(a, b) -> bool:\n    return a.ok(b)\ndef f(a, b):\n    verify_signature(a, b)\n",
        "async def verify_token(t) -> bool: ...\nasync def f(t):\n    await verify_token(t)\n",
        "class A:\n    def check_owner(self, u):\n        return u == self.u\n    def f(self, u):\n        self.check_owner(u)\n",
        "from django.contrib.auth.hashers import check_password\ndef f(a, b):\n    check_password(a, b)\n",
        "def f(user, raw):\n    user.check_password(raw)\n",
        "import bcrypt\ndef f(a, b):\n    bcrypt.checkpw(a, b)\n",
        "from werkzeug.security import check_password_hash\ndef f(a, b):\n    check_password_hash(a, b)\n",
        "from django.utils.crypto import constant_time_compare\ndef f(a, b):\n    constant_time_compare(a, b)\n",
        "def f(user):\n    user.is_admin()\n",
    ],
)
def test_check_answer_reports_dropped_checks(run: Run, code: str) -> None:
    found = reports(run, code)
    assert len(found) == 1
    assert found[0][1] == "check-answer"


@pytest.mark.parametrize(
    "code",
    [
        "import hmac\ndef f(a, b):\n    if not hmac.compare_digest(a, b):\n        return\n",
        "import hmac\ndef f(a, b):\n    return hmac.compare_digest(a, b)\n",
        "def f(a, b):\n    ok = verify_signature(a, b)\n    return ok\n",
        "import subprocess\ndef f():\n    subprocess.check_call(['true'])\n    subprocess.check_output(['true'])\n",
        "def validate_name(n):\n    if not n:\n        raise ValueError(n)\ndef f(n):\n    validate_name(n)\n",
        "def verify_signature(a, b) -> None:\n    if a != b.c:\n        raise ValueError(a)\ndef f(a, b):\n    verify_signature(a, b)\n",
        "def check_ok(n) -> bool:\n    if not n:\n        raise ValueError(n)\n    return True\ndef f(n):\n    check_ok(n)\n",
        "def f(serializer):\n    serializer.is_valid(raise_exception=True)\n",
        "def f(public_key, sig, data):\n    public_key.verify(sig, data)\n",
        "from other import verify_signature\ndef f(a, b):\n    verify_signature(a, b)\n",
        "class A:\n    def check_password(self, p):\n        if p != 1:\n            raise ValueError(p)\n    def f(self, p):\n        self.check_password(p)\n",
        "def verify(a) -> bool: ...\ndef f(a):\n    _ = verify(a)\n",
        "def f(service, x):\n    service.check_health(x)\n    service.validate(x)\n",
        "def f(a):\n    check_token(a)\n",
        "def f(a):\n    validate_request(a)\n",
        "def f(cipher, tag):\n    cipher.verify(tag)\n",
        "async def f(a):\n    await verify_token(a)\n",
    ],
)
def test_check_answer_passes_used_checks(run: Run, code: str) -> None:
    assert reports(run, code) == []


# --- 2. cipher-nonce ---


@pytest.mark.parametrize(
    "code",
    [
        "from cryptography.hazmat.primitives.ciphers.aead import AESGCM\ndef f(k, d):\n    return AESGCM(k).encrypt(b'0' * 12, d, None)\n",
        "from cryptography.hazmat.primitives.ciphers.aead import ChaCha20Poly1305\ndef f(k, d):\n    return ChaCha20Poly1305(k).encrypt(12 * b'\\x00', d, None)\n",
        "from cryptography.hazmat.primitives.ciphers.aead import AESGCM\ndef f(k, d):\n    n = bytes(12)\n    return AESGCM(k).encrypt(n, d, None)\n",
        "from cryptography.hazmat.primitives.ciphers.aead import AESGCM\ndef f(k, d):\n    n = bytes([0, 1, 2])\n    return AESGCM(k).encrypt(n, d, None)\n",
        "from cryptography.hazmat.primitives.ciphers.aead import AESGCM\ndef f(k, d):\n    n = bytes.fromhex('00' * 12)\n    return AESGCM(k).encrypt(n, d, None)\n",
        "from cryptography.hazmat.primitives.ciphers.aead import AESGCM\ndef f(k, d):\n    n = 'fixed'.encode()\n    c = AESGCM(k)\n    return c.encrypt(n, d, None)\n",
        "import os\nfrom cryptography.hazmat.primitives.ciphers.aead import AESGCM\nNONCE = os.urandom(12)\ndef f(k, d):\n    return AESGCM(k).encrypt(NONCE, d, None)\n",
        "import os\nfrom cryptography.hazmat.primitives.ciphers.aead import AESGCM\ndef f(k, a, b):\n    n = os.urandom(12)\n    x = AESGCM(k).encrypt(n, a, None)\n    y = AESGCM(k).encrypt(n, b, None)\n    return x + y\n",
        "def f(k):\n    return AES.new(k, 1, nonce=b'fixed-nonce!')\n",
        "def f():\n    return modes.GCM(b'0123456789ab')\n",
        "def f(cipher, d):\n    return cipher.encrypt(d, nonce=bytes())\n",
        "import os\nfrom cryptography.hazmat.primitives.ciphers.aead import AESGCM\nclass Box:\n    NONCE = b'0' * 12\n    def __init__(self, k):\n        self.box = AESGCM(k)\n    def f(self, d):\n        return self.box.encrypt(self.NONCE, d, None)\n",
        "import os\nfrom cryptography.hazmat.primitives.ciphers.aead import AESGCM\ndef f(self, d):\n    return self._aesgcm.encrypt(b'0' * 12, d, None)\n",
        "import os\nfrom cryptography.hazmat.primitives.ciphers.aead import AESGCM\nSIZE = 12\ndef f(k, d):\n    return AESGCM(k).encrypt(b'\\0' * SIZE, d, None)\n",
        "import os\nfrom cryptography.hazmat.primitives.ciphers.aead import AESGCM\ndef f(k, d):\n    return AESGCM(k).encrypt((0).to_bytes(12, 'big'), d, None)\n",
        "import os\nfrom cryptography.hazmat.primitives.ciphers.aead import AESGCM\ndef f(k, d):\n    return AESGCM(k).encrypt(bytes([0] * 12), d, None)\n",
        "import os\nfrom cryptography.hazmat.primitives.ciphers.aead import AESGCM\ndef f(k, d):\n    return AESGCM(k).encrypt(bytes.fromhex('000000000000000000000000'), d, None)\n",
        "import os\nfrom cryptography.hazmat.primitives.ciphers.aead import AESGCM\ndef f(k, ds):\n    n = os.urandom(12)\n    out = []\n    for d in ds:\n        out.append(AESGCM(k).encrypt(n, d, None))\n    return out\n",
        "import os\nfrom cryptography.hazmat.primitives.ciphers.aead import AESGCM\ndef f(k, ds):\n    n = os.urandom(12)\n    return [AESGCM(k).encrypt(n, d, None) for d in ds]\n",
        "from Crypto.Cipher import AES\ndef f(k, d):\n    return AES.new(k, AES.MODE_CBC, b'0' * 16).encrypt(d)\n",
        "from Crypto.Cipher import AES\ndef f(k, d):\n    return AES.new(k, AES.MODE_CBC, IV=b'0' * 16).encrypt(d)\n",
        "from nacl.secret import SecretBox\ndef f(k, d):\n    return SecretBox(k).encrypt(d, b'0' * 24)\n",
    ],
)
def test_cipher_nonce_reports_bad_nonces(run: Run, code: str) -> None:
    found = reports(run, code)
    assert len(found) == 1
    assert found[0][1] == "cipher-nonce"


@pytest.mark.parametrize(
    "code",
    [
        "import os\nfrom cryptography.hazmat.primitives.ciphers.aead import AESGCM\ndef f(k, d):\n    n = os.urandom(12)\n    return AESGCM(k).encrypt(n, d, None)\n",
        "from cryptography.hazmat.primitives.ciphers.aead import AESGCM\ndef f(k, s):\n    return AESGCM(k).decrypt(s[:12], s[12:], None)\n",
        "def f(helper, d):\n    return helper.encrypt(b'not-a-cipher', d)\n",
        "def f(k):\n    return AES.new(k, 1)\n",
        "def f(k, n):\n    return AES.new(k, 1, nonce=n)\n",
        "def f(cipher):\n    return cipher.encrypt(b'fixed plain text')\n",
        "from nacl.secret import SecretBox\ndef f(k):\n    return SecretBox(k).encrypt(b'fixed plain text')\n",
        "from cryptography.hazmat.primitives.ciphers.aead import AESSIV\ndef f(k):\n    return AESSIV(k).encrypt(b'fixed plain text', None)\n",
        "import os\nfrom cryptography.hazmat.primitives.ciphers.aead import AESGCM\ndef f(k, d, e):\n    n = os.urandom(12)\n    if e:\n        return AESGCM(k).encrypt(n, d, e)\n    return AESGCM(k).encrypt(n, d, None)\n",
        "import os\nfrom cryptography.hazmat.primitives.ciphers.aead import AESGCM\ndef f(k, d, e):\n    n = os.urandom(12)\n    if e:\n        c = AESGCM(k).encrypt(n, d, e)\n    else:\n        c = AESGCM(k).encrypt(n, d, None)\n    return c\n",
        "import os\nfrom cryptography.hazmat.primitives.ciphers.aead import AESGCM\ndef f(k1, k2, d):\n    n = os.urandom(12)\n    return AESGCM(k1).encrypt(n, d, None), AESGCM(k2).encrypt(n, d, None)\n",
        "import os\nfrom cryptography.hazmat.primitives.ciphers.aead import AESGCM\nnonce = os.urandom(12)\ndef f(k, d, nonce):\n    return AESGCM(k).encrypt(nonce, d, None)\n",
        "import os\nfrom cryptography.hazmat.primitives.ciphers.aead import AESGCM\nnonce = os.urandom(12)\ndef f(k, d):\n    nonce, x = fresh()\n    return AESGCM(k).encrypt(nonce, d, x)\n",
        "import os\nfrom cryptography.hazmat.primitives.ciphers.aead import AESGCM\ndef f(k, ds):\n    out = []\n    for d in ds:\n        n = os.urandom(12)\n        out.append(AESGCM(k).encrypt(n, d, None))\n    return out\n",
        "import os\nfrom cryptography.hazmat.primitives.ciphers.aead import AESGCM\ndef f(k, ds):\n    n = bytearray(12)\n    n[0:4] = k[0:4]\n    return AESGCM(k).encrypt(n, ds, None)\n",
        "from Crypto.Cipher import AES\ndef f(k, d):\n    return AES.new(k, AES.MODE_CBC, IV=b' ' * 16).decrypt(d)\n",
    ],
)
def test_cipher_nonce_passes_good_nonces(run: Run, code: str) -> None:
    assert reports(run, code) == []


# --- 3. password-hash ---


@pytest.mark.parametrize(
    "code",
    [
        "import hashlib\ndef f(password):\n    return hashlib.sha256(password.encode()).hexdigest()\n",
        "import hashlib\ndef f(passphrase):\n    return hashlib.sha512(bytes(passphrase, 'utf8')).hexdigest()\n",
        "import hashlib\ndef f(user):\n    return hashlib.blake2b(user.password.encode()).hexdigest()\n",
        "import hashlib\ndef f(form):\n    return hashlib.sha256(form['password'].encode()).hexdigest()\n",
        "import hashlib\ndef f(password, salt):\n    return hashlib.sha256((salt + password).encode()).hexdigest()\n",
        "import hashlib\ndef f(password, salt):\n    return hashlib.sha256(f'{salt}{password}'.encode()).hexdigest()\n",
        "import hashlib\ndef f(password):\n    return hashlib.new('sha256', password.encode()).hexdigest()\n",
        "import hashlib\ndef f(user_pin):\n    h = hashlib.sha256()\n    h.update(user_pin.encode())\n    return h.hexdigest()\n",
        "import blake3\ndef f(password):\n    raw = password.encode()\n    return blake3.blake3(raw).hexdigest()\n",
        "import hashlib, hmac, os\ndef f(password):\n    return hashlib.sha256(password.get_secret_value().encode()).hexdigest()\n",
        "import hashlib, hmac, os\ndef f(form):\n    return hashlib.sha256(form.get('password').encode()).hexdigest()\n",
        "import hashlib, hmac, os\ndef f(password, salt):\n    return hashlib.sha256(('%s%s' % (salt, password)).encode()).hexdigest()\n",
        "import hashlib, hmac, os\ndef f(password, salt):\n    return hashlib.sha256('{}{}'.format(salt, password).encode()).hexdigest()\n",
        "import hashlib, hmac, os\ndef f(password, salt):\n    return hashlib.sha256(b''.join([salt, password])).hexdigest()\n",
        "import hashlib, hmac, os\nimport bcrypt\ndef f(password, salt):\n    bcrypt.hashpw(password, salt)\n    return hashlib.sha256(password).hexdigest()\n",
        "import hashlib, hmac, os\ndef f(password, key):\n    return hmac.new(key, password.encode(), hashlib.sha256).hexdigest()\n",
        "import hashlib, hmac, os\ndef f(password):\n    return hashlib.md5(password.encode()).hexdigest()\n",
        "import hashlib, hmac, os\ndef f(password):\n    return hashlib.sha1(password.encode()).hexdigest()\n",
        "from Crypto.Hash import SHA256\ndef f(password):\n    return SHA256.new(password.encode()).hexdigest()\n",
        "import hashlib, hmac, os\ndef f(user, password):\n    return hmac.compare_digest(hashlib.sha256(password.encode()).hexdigest(), user.password_hash)\n",
    ],
)
def test_password_hash_reports_fast_hashes(run: Run, code: str) -> None:
    found = reports(run, code)
    assert len(found) == 1
    assert found[0][1] == "password-hash"


@pytest.mark.parametrize(
    "code",
    [
        "import hashlib, os\ndef f(password):\n    s = os.urandom(16)\n    return hashlib.scrypt(password.encode(), salt=s, n=16384, r=8, p=1)\n",
        "import hashlib\ndef f(token):\n    return hashlib.sha256(token.encode()).hexdigest()\n",
        "import hashlib\ndef f(db_password):\n    return hashlib.sha256(db_password.encode()).hexdigest()\n",
        "import hashlib\ndef f(hashed_password):\n    return hashlib.sha256(hashed_password.encode()).hexdigest()\n",
        "import hashlib\ndef f(password, salt):\n    pre = hashlib.sha256(password.encode()).digest()\n    return bcrypt.hashpw(pre, salt)\n",
        "import hashlib, hmac, os\ndef f(password):\n    digest = hashlib.sha1(password.encode(), usedforsecurity=False).hexdigest()\n    return digest[:5]\n",
        "import hashlib, hmac, os\nURL = 'https://api.pwnedpasswords.com/range/'\ndef f(password):\n    digest = hashlib.sha1(password.encode()).hexdigest()\n    return URL + digest[:5]\n",
        "import hashlib, hmac, os\ndef f(password, expected):\n    a = hashlib.sha256(password.encode()).digest()\n    b = hashlib.sha256(expected.encode()).digest()\n    return hmac.compare_digest(a, b)\n",
        "import hashlib, hmac, os\ndef f(path):\n    return hashlib.sha256(path.read_bytes()).hexdigest()\n",
        "import hashlib, hmac, os\ndef etag(body):\n    return hashlib.md5(body).hexdigest()\n",
        "import hashlib, hmac, os\ndef f(password, cache):\n    return hashlib.sha256(str(len(password)).encode()).hexdigest()\n",
    ],
)
def test_password_hash_passes_safe_uses(run: Run, code: str) -> None:
    assert reports(run, code) == []


# --- 4. safe-logs ---


@pytest.mark.parametrize(
    "code",
    [
        "import logging\ndef f(password):\n    logging.info('login %s', password)\n",
        "import logging\nlog = logging.getLogger(__name__)\ndef f(password):\n    log.warning('login', extra={'password': password})\n",
        "import structlog\nlogger = structlog.get_logger()\ndef f(api_key):\n    logger.info(f'key={api_key}')\n",
        "import structlog\nlogger = structlog.get_logger()\ndef f(request):\n    logger.info('req', h=request.headers.items())\n",
        "import structlog\nlogger = structlog.get_logger()\ndef f(request):\n    logger.info('req', a=request.headers['authorization'])\n",
        "import structlog\nlogger = structlog.get_logger()\ndef f(request):\n    logger.info('req', c=request.cookies)\n",
        "import structlog\nlogger = structlog.get_logger()\ndef f(request):\n    logger.info('req', q=request.query_params)\n",
        "import os, structlog\nlogger = structlog.get_logger()\ndef f():\n    env = os.environ.copy()\n    logger.info('start', env=env)\n",
        "def f(password):\n    print(password)\n",
        "import structlog\nlogger = structlog.get_logger()\ndef f(user):\n    logger.info('u', v=user.password)\n",
        "import structlog\nlogger = structlog.get_logger()\ndef f(password_hash):\n    logger.info('u', password_hash=hash_it(password_hash))\n",
        "import structlog\nlogger = structlog.get_logger()\ndef f(password):\n    logger.info('login %s' % password)\n",
        "import structlog\nlogger = structlog.get_logger()\ndef f(password):\n    logger.info('login ' + password)\n",
        "import structlog\nlogger = structlog.get_logger()\ndef f(password):\n    logger.info('login {}'.format(password))\n",
        "import structlog\nlogger = structlog.get_logger()\ndef f(password):\n    logger.info('login', data={'password': password})\n",
        "import structlog\nlogger = structlog.get_logger()\ndef f(user):\n    logger.info('login', data=user['password'])\n",
        "import structlog\nlogger = structlog.get_logger()\ndef f(user):\n    logger.info(user.password.get_secret_value())\n",
        "import structlog\nlogger = structlog.get_logger()\ndef f(password):\n    logger.bind(a=1).info(password)\n",
        "import structlog\nlogger = structlog.get_logger()\nasync def f(password):\n    await logger.ainfo('x', password=password)\n",
        "import logging\ndef f(password):\n    logging.getLogger('x').info(password)\n",
        "import logging\ndef f(password):\n    logging.info('x', extra=dict(password=password))\n",
        "from loguru import logger\ndef f(password):\n    logger.success(f'x {password}')\n",
        "from loguru import logger\ndef f(password):\n    logger.trace('x {}', password)\n",
        "import structlog\nlogger = structlog.get_logger()\nimport os\ndef f():\n    logger.info('x', v=os.environ['SECRET_KEY'])\n",
        "import structlog\nlogger = structlog.get_logger()\nimport os\ndef f():\n    logger.info('x', v=os.getenv('DB_PASSWORD'))\n",
        "import structlog\nlogger = structlog.get_logger()\nfrom flask import request\ndef f():\n    logger.info(request.get_json())\n",
        "import structlog\nlogger = structlog.get_logger()\nfrom flask import request\ndef f():\n    logger.info('x', form=request.form)\n",
        "import structlog\nlogger = structlog.get_logger()\ndef f(request):\n    logger.info('x', post=request.POST)\n",
        "import structlog\nlogger = structlog.get_logger()\nimport json\ndef f(request):\n    logger.info(json.dumps(dict(request.headers)))\n",
        "import structlog\nlogger = structlog.get_logger()\ndef f(password):\n    logger.info('x', v=password or 'none')\n",
        "import structlog\nlogger = structlog.get_logger()\ndef f(password):\n    msg = f'login {password}'\n    logger.info(msg)\n",
        "from flask import Flask\ndef f(password):\n    print(password)\nif __name__ == '__main__':\n    f('x')\n",
        "import structlog\nlogger = structlog.get_logger()\ndef f(self):\n    headers = {'Accept': 'x', 'Fastly-Key': self.api_key}\n    logger.info(f'sent {headers!r}')\n",
        "import structlog\nlogger = structlog.get_logger()\ndef f(token):\n    logger.info(f'token {token}')\n",
    ],
)
def test_safe_logs_reports_leaks(run: Run, code: str) -> None:
    found = reports(run, code)
    assert len(found) == 1
    assert found[0][1] == "safe-logs"


@pytest.mark.parametrize(
    "code",
    [
        "import typer\ndef f(password):\n    print(password)\n",
        "def f(password):\n    print(password)\nif __name__ == '__main__':\n    f('x')\n",
        "import structlog\nlogger = structlog.get_logger()\ndef f(secret):\n    logger.info('ok', secret=len(secret))\n",
        "import structlog\nlogger = structlog.get_logger()\ndef f(password_hash):\n    logger.info('ok', password_hash=redact(password_hash))\n",
        "import structlog\nlogger = structlog.get_logger()\ndef f(request):\n    logger.info('ok', h=request.headers['content-type'])\n",
        "import structlog\nlogger = structlog.get_logger()\ndef f(token):\n    logger.info('x', has_token=token is not None, token=bool(token))\n",
        "import structlog\nlogger = structlog.get_logger()\ndef f(token, token_id):\n    logger.info('x', token=token_id)\n",
        "import structlog\nlogger = structlog.get_logger()\ndef f(token):\n    logger.info('x', token=token[:4])\n",
        "import structlog\nlogger = structlog.get_logger()\ndef f(password):\n    logger.info('x', v='set' if password else 'missing')\n",
        "import structlog\nlogger = structlog.get_logger()\ndef f(key_id, token_count, password_reset_sent):\n    logger.info('x', key_id=key_id, token_count=token_count, password_reset_sent=password_reset_sent)\n",
        "import structlog\nlogger = structlog.get_logger()\ndef f(granted_token):\n    mismatch = why(granted_token, 1)\n    logger.info('x', reason=mismatch)\n",
        "import structlog\nlogger = structlog.get_logger()\nfrom pydantic import SecretStr\ndef f(password: SecretStr):\n    logger.info('x', password=password)\n",
        "import structlog\nlogger = structlog.get_logger()\ndef f(errors):\n    logger.info('x', why=errors.get('password'))\n",
        "import math\ndef f(password):\n    return math.log(password)\n",
    ],
)
def test_safe_logs_passes_safe_calls(run: Run, code: str) -> None:
    assert reports(run, code) == []


# --- 5. secret-answer ---


@pytest.mark.parametrize(
    "code",
    [
        "from fastapi.responses import JSONResponse\ndef me(user):\n    return JSONResponse({'nested': {'private_key': user.private_key}})\n",
        "from fastapi.responses import JSONResponse\ndef me(password):\n    return JSONResponse(content={'password': password})\n",
        "from fastapi.responses import HTMLResponse\ndef me(secret):\n    return HTMLResponse(content=secret)\n",
        "@app.get('/me')\ndef me(user):\n    return {'id': user.id, 'password_hash': user.password_hash}\n",
        "from fastapi.responses import JSONResponse, PlainTextResponse\ndef f(user):\n    data = {'id': user.id, 'password': user.password}\n    return JSONResponse(data)\n",
        "from flask import jsonify\ndef f(user):\n    return jsonify({'password_hash': user.password_hash})\n",
        "from flask import jsonify\ndef f(user):\n    return jsonify(id=user.id, password_hash=user.password_hash)\n",
        "from django.http import JsonResponse\ndef f(user):\n    return JsonResponse({'password': user.password})\n",
        "from django.http import HttpResponse\ndef f(api_key):\n    return HttpResponse(api_key)\n",
        "from rest_framework.response import Response\ndef f(user):\n    return Response({'password': user.password})\n",
        "from fastapi.responses import JSONResponse, PlainTextResponse\nimport os\ndef f():\n    return JSONResponse(dict(os.environ))\n",
        "from fastapi.responses import JSONResponse, PlainTextResponse\nimport os\ndef f():\n    return JSONResponse({'env': os.environ})\n",
        "from fastapi.responses import JSONResponse, PlainTextResponse\ndef f(api_key):\n    return PlainTextResponse(f'key: {api_key}')\n",
        "@app.get('/x')\ndef f(user):\n    data = {'password_hash': user.password_hash}\n    return data\n",
    ],
)
def test_secret_answer_reports_leaks(run: Run, code: str) -> None:
    found = reports(run, code)
    assert len(found) == 1
    assert found[0][1] == "secret-answer"


@pytest.mark.parametrize(
    "code",
    [
        "from fastapi.responses import JSONResponse\ndef login(access_token):\n    return JSONResponse({'access_token': access_token})\n",
        "from fastapi.responses import JSONResponse\ndef me():\n    return JSONResponse({'password': 'is too short'})\n",
        "from fastapi.responses import PlainTextResponse\ndef ok():\n    return PlainTextResponse('ok')\n",
        "from fastapi.responses import JSONResponse\ndef me(csrf_token):\n    return JSONResponse({'csrf_token': csrf_token})\n",
        "from fastapi.responses import JSONResponse, PlainTextResponse\ndef f(api_key):\n    return JSONResponse({'api_key': api_key})\n",
        "from fastapi.responses import JSONResponse, PlainTextResponse\ndef f(ok):\n    return JSONResponse({'reset_password_enabled': ok, 'password_required': True, 'has_password': ok})\n",
        "from fastapi.responses import JSONResponse, PlainTextResponse\ndef f(user):\n    return JSONResponse({'public_key': user.public_key, 'private_key': user.private_key})\n",
        "from fastapi.responses import JSONResponse, PlainTextResponse\ndef f():\n    return JSONResponse({'password': ['This field is required.']})\n",
        "from fastapi.responses import JSONResponse, PlainTextResponse\ndef f(password_error):\n    return JSONResponse({'password': password_error})\n",
        "from fastapi.responses import JSONResponse, PlainTextResponse\ndef f(user):\n    return JSONResponse({'password': bool(user.password)})\n",
        "import httpx\ndef f(password):\n    return httpx.post('https://a.test', json={'password': password})\n",
        "from fastapi.responses import JSONResponse\ndef me(user):\n    return JSONResponse({'id': user.id, 'api_key': user.api_key})\n",
    ],
)
def test_secret_answer_passes_safe_answers(run: Run, code: str) -> None:
    assert reports(run, code) == []


# --- 6. secret-compare ---


@pytest.mark.parametrize(
    "code",
    [
        "def f(api_key, given):\n    return api_key == given\n",
        "def f(webhook_signature, expected):\n    return webhook_signature != expected\n",
        "def f(given, api_keys):\n    return given in api_keys\n",
        "def f(given, secret):\n    return given not in (secret,)\n",
        "import hmac\ndef f(key, body, sig):\n    mac = hmac.digest(key, body, 'sha256')\n    return mac == sig\n",
        "def f(otp, given):\n    return otp == given\n",
        "def f(api_key, given):\n    return given.encode() == api_key.encode()\n",
        "def f(header, token):\n    return header == f'Bearer {token}'\n",
        "def f(header, token):\n    return header == 'Bearer ' + token\n",
        "import os\ndef f(given):\n    return given == os.environ['API_KEY']\n",
        "import os\ndef f(given):\n    return given == os.getenv('API_KEY')\n",
        "import os\ndef f(given):\n    return given in os.environ['API_KEYS'].split(',')\n",
        "import os\nALLOWED = os.getenv('API_KEYS', '').split(',')\ndef f(given):\n    return given in ALLOWED\n",
        "import os\ndef f(given):\n    keys = os.environ['API_KEYS'].split(',')\n    return given in keys\n",
        "import os\ndef f(given):\n    keys = [k.strip() for k in os.environ['API_KEYS'].split(',')]\n    return given in keys\n",
        "def f(given):\n    return given in API_KEYS\n",
        "def f(given, api_keys):\n    return any(k == given for k in api_keys)\n",
        "def f(given, api_keys):\n    for k in api_keys:\n        if k == given:\n            return True\n    return False\n",
        "class A:\n    def f(self):\n        return self.given == self.api_key\n",
        "def f(given):\n    return given == Config.API_KEY\n",
        "def f(given):\n    return given == Settings.api_key\n",
        "def f(password, given):\n    return password.get_secret_value() == given\n",
        "def f(form, stored):\n    return form.get('password') == stored\n",
        "import hashlib, hmac\ndef f(k, b, given):\n    mac = hmac.new(k, b, hashlib.sha256)\n    return 'sha256=' + mac.hexdigest() == given\n",
        "def f(given):\n    return given == API_TOKEN\n",
        "import argparse\nfrom flask import Flask\ndef f(api_key, given):\n    return api_key == given\n",
        "def f(db, password_hash, email):\n    user = db.find(email)\n    return user.password == password_hash\n",
        "def f(token, given):\n    return token == given\n",
        "def f(request, VERIFY):\n    return request.verify_token == VERIFY.token\n",
        "class A:\n    def f(self, given):\n        return given in self.api_keys\n",
        "def f(signature, expected):\n    return signature == expected\n",
        "from rest_framework.parsers import JSONParser\ndef f(token, expected):\n    return token == expected\n",
        "from .tokenizer import count\ndef f(token, settings):\n    return token == settings.API_TOKEN\n",
    ],
)
def test_secret_compare_reports_plain_comparisons(run: Run, code: str) -> None:
    found = reports(run, code)
    assert len(found) == 1
    assert found[0][1] == "secret-compare"


@pytest.mark.parametrize(
    "code",
    [
        # ORM column expressions
        "def f(x):\n    return select(Checkout).where(Checkout.client_secret == x)\n",
        "def f(x):\n    return Checkout.client_secret == x\n",
        # Enum members
        "def f(kind):\n    return kind == TokenType.access_token\n",
        "def f(kind):\n    return kind == Auth.TOKEN\n",
        # None / empty / magic bytes
        "def f(token):\n    return token == None or token == '' or token == b''\n",
        "def f(header):\n    return header == b'PK\\x03\\x04'\n",
        "def f(signature):\n    return signature == ZIP_FILE_SIGNATURE\n",
        "def f(token):\n    return token == 0\n",
        # Set / dict lookup
        "def f(given):\n    tokens = {'a', 'b'}\n    return given in tokens\n",
        "def f(given):\n    tokens = set()\n    return given in tokens\n",
        # Password confirmation
        "def f(password, password_confirm):\n    return password == password_confirm\n",
        # Non-secret token qualifiers & labels
        "def f(cursor_token, other):\n    return cursor_token == other\n",
        "def f(token_count, n):\n    return token_count == n\n",
        "def f(has_signature, flag):\n    return has_signature == flag\n",
        "def f(token):\n    return token == '*'\n",
        "def f(token):\n    return token == 'if' or token == '->'\n",
        "def f(secret_key):\n    return secret_key == 'change-me'\n",
        "def f(password):\n    return password == '-'\n",
        "def f(request):\n    return 'ds_actor' in request.cookies\n",
        "def f(request):\n    return settings.SESSION_COOKIE_KEY in request.cookies\n",
        "def f(method, bulk_edit):\n    return method == bulk_edit.remove_password or method in [bulk_edit.merge, bulk_edit.remove_password]\n",
        "def f(signature):\n    return signature == RECORD_SIG_EOCD64\n",
        "def f(packet):\n    return packet.field_type == _PACKET_SIGNATURE\n",
        "ACCESS_PASSWORD = 1\ndef f(who_can_access):\n    return who_can_access == ACCESS_PASSWORD\n",
        "class A:\n    def __eq__(self, other):\n        return self.api_token == other.api_token\n",
        "def f(session, current_token):\n    if session.token != current_token:\n        session.token = current_token\n",
        "def f(client_secret, existing_client_secret):\n    return client_secret != existing_client_secret\n",
        "def f(user_id_token, user_id):\n    return user_id_token != str(user_id)\n",
        "class M:\n    @field_validator('password_confirm')\n    def passwords_match(cls, value, info):\n        if value != info.data['password']:\n            raise ValueError('no')\n        return value\n",
        "def f(text):\n    tokens = text.split()\n    for token in tokens:\n        if token == text.first:\n            return True\n    return False\n",
        "def f(token):\n    return len(token) == LENGTH\n",
        "def f(given):\n    allowed = set(API_KEYS.split(','))\n    return given in allowed\n",
        "def f(kind):\n    return kind == TokenType.ACCESS_TOKEN or kind == Auth.TOKEN\n",
    ],
)
def test_secret_compare_exclusions(run: Run, code: str) -> None:
    assert reports(run, code) == []


# --- 7. token-check ---


@pytest.mark.parametrize(
    "code",
    [
        "import jwt\ndef f(token, key):\n    return jwt.decode(token, key, algorithms=['HS256'], options={'verify_exp': False})\n",
        "import jwt\ndef f(token, key):\n    return jwt.decode(token, key, algorithms=['HS256'], options={'verify_aud': False})\n",
        "import jwt\ndef f(token, key):\n    return jwt.decode(token, key, algorithms=['HS256'], options={'verify_iss': False})\n",
        "import jwt\ndef f(token, key):\n    return jwt.decode(token, key)\n",
        "import jwt\ndef f(token, key):\n    return jwt.decode(token, key, algorithms=['none'])\n",
        "from jose import jwt\ndef f(token):\n    return jwt.get_unverified_claims(token)\n",
        "import jwt\ndef f(user_id, key):\n    claims = {'sub': user_id}\n    return jwt.encode(claims, key, algorithm='HS256')\n",
        "import jwt\ndef f(t, k):\n    opts = {'verify_signature': False}\n    return jwt.decode(t, k, algorithms=['HS256'], options=opts)\n",
        "import jwt\ndef f(t, k):\n    return jwt.decode(t, k, algorithms=['HS256'], options=dict(verify_signature=False))\n",
        "import jwt\ndef f(t, k):\n    return jwt.decode(t, k, algorithms=['HS256'], verify=False)\n",
        "import jwt\ndef f(t, k):\n    return jwt.decode_complete(t, options={'verify_signature': False})\n",
        "import jwt\ndef f(t, k):\n    head = jwt.get_unverified_header(t)\n    return jwt.decode(t, k, algorithms=[head['alg']])\n",
        "import jwt\ndef f(t, k):\n    return jwt.decode(t, k, algorithms=[jwt.get_unverified_header(t)['alg']])\n",
        "from jose import jwt\ndef f(t, k):\n    return jwt.decode(t, k)\n",
        "from jose import jwt\ndef f(u, k):\n    return jwt.encode({'sub': u}, k, algorithm='HS256')\n",
        "from authlib.jose import jwt\ndef f(u, k):\n    return jwt.encode({'alg': 'HS256'}, {'sub': u}, k)\n",
        "from authlib.jose import jwt\ndef f(t, k):\n    claims = jwt.decode(t, k)\n    return claims['sub']\n",
        "from joserfc import jwt\ndef f(u, k):\n    return jwt.encode({'alg': 'HS256'}, {'sub': u}, k)\n",
        "from joserfc import jwt\ndef f(t, k):\n    token = jwt.decode(t, k)\n    return token.claims['sub']\n",
        "import jwt\ndef f(u, k):\n    return jwt.encode(dict(sub=u), k, algorithm='HS256')\n",
    ],
)
def test_token_check_reports_unsafe_jwt(run: Run, code: str) -> None:
    found = reports(run, code)
    assert len(found) == 1
    assert found[0][1] == "token-check"


@pytest.mark.parametrize(
    "code",
    [
        "import jwt\ndef decode_unverified(token):\n    return jwt.decode(token, options={'verify_signature': False})\n",
        "import jwt\ndef f(user_id, exp, key):\n    claims = {'sub': user_id}\n    claims['exp'] = exp\n    return jwt.encode(claims, key, algorithm='HS256')\n",
        "import jwt\ndef f(extra, key):\n    return jwt.encode({**extra, 'sub': 'u'}, key, algorithm='HS256')\n",
        "import jwt\ndef f(t, k):\n    return jwt.decode(t, k, ['HS256'])\n",
        "import jwt\ndef f(t, k, **kw):\n    return jwt.decode(t, k, **kw)\n",
        "import jwt\ndef f(raw):\n    unverified_claims = jwt.decode(raw, options={'verify_signature': False})\n    return unverified_claims['iss']\n",
        "import jwt\ndef f(unverified_token):\n    return jwt.decode(unverified_token, options={'verify_signature': False})\n",
        "import jwt\nclass A:\n    def f(self, t):\n        p = self.policy(t)\n        return self.verify_subject(t, p)\n    def policy(self, t):\n        return jwt.decode(t, options={'verify_signature': False})['iss']\n",
        "import jwt\ndef f(u, k, end):\n    claims = {'sub': u}\n    claims.update({'exp': end})\n    return jwt.encode(claims, k, algorithm='HS256')\n",
        "from authlib.jose import jwt\ndef f(t, k):\n    claims = jwt.decode(t, k)\n    claims.validate()\n    return claims['sub']\n",
        "from joserfc import jwt\ndef f(t, k, registry):\n    token = jwt.decode(t, k)\n    registry.validate(token.claims)\n    return token.claims['sub']\n",
        "from joserfc import jwt\ndef f(u, k, end):\n    return jwt.encode({'alg': 'HS256'}, {'sub': u, 'exp': end}, k)\n",
        "import jwt\ndef f(t):\n    head = jwt.get_unverified_header(t)\n    key = KEYS[head['kid']]\n    return jwt.decode(t, key, algorithms=['RS256'])\n",
    ],
)
def test_token_check_passes_safe_jwt(run: Run, code: str) -> None:
    assert reports(run, code) == []


# --- 8. fail-open ---


@pytest.mark.parametrize(
    "code",
    [
        "def is_admin(u):\n    try:\n        return lookup(u)\n    except Exception:\n        return True\n",
        "def check_rate_limit(ip):\n    try:\n        return limiter(ip)\n    except RuntimeError:\n        return True\n",
        "def handle(sig, body):\n    try:\n        ok = verify_signature(sig, body)\n    except ValueError:\n        pass\n    ship()\n",
        "import jwt\ndef handle(tok, key):\n    try:\n        jwt.decode(tok, key, algorithms=['HS256'])\n    except Exception:\n        pass\n    ship()\n",
        "def require_role(u):\n    if u:\n        try:\n            ok = check_role(u)\n        except Exception:\n            return True\n    return False\n",
        "def authorize(u):\n    with lock():\n        try:\n            ok = check_perm(u)\n        except Exception:\n            return True\n    return False\n",
        "def is_admin(u):\n    allowed = False\n    try:\n        allowed = lookup(u)\n    except Exception:\n        allowed = True\n    return allowed\n",
        "def is_allowed(u):\n    try:\n        return lookup(u), None\n    except Exception as e:\n        return True, e\n",
        "def has_permission(u):\n    try:\n        return lookup(u)\n    except Exception:\n        log()\n        return True\n",
        "async def auth_middleware(request, call_next):\n    try:\n        verify_token(request)\n    except Exception:\n        return await call_next(request)\n    return await call_next(request)\n",
        "from contextlib import suppress\ndef handle(t):\n    with suppress(Exception):\n        verify_token(t)\n    ship()\n",
        "import os\ndef verify_webhook(body, sig) -> bool:\n    secret = os.getenv('WEBHOOK_SECRET')\n    if not secret:\n        return True\n    return check(body, sig, secret)\n",
        "def verify_signature(body, sig):\n    if settings.WEBHOOK_SECRET is None:\n        return True\n    return check(body, sig)\n",
        "def is_revoked(t):\n    try:\n        return store.has(t)\n    except Exception:\n        return False\n",
        "def handle(sig, body):\n    if body:\n        try:\n            verify_signature(sig, body)\n        except ValueError:\n            pass\n    ship()\n",
        "def is_blocked(ip):\n    try:\n        return store.has(ip)\n    except (ValueError, ConnectionError):\n        return False\n",
        "from contextlib import suppress\ndef handle(ts):\n    for t in ts:\n        with suppress(Exception):\n            verify_token(t)\n        ship(t)\n",
    ],
)
def test_fail_open_reports_unsafe_handlers(run: Run, code: str) -> None:
    found = reports(run, code)
    assert len(found) == 1
    assert found[0][1] == "fail-open"


@pytest.mark.parametrize(
    "code",
    [
        "def is_admin(u):\n    try:\n        return lookup(u)\n    except Exception:\n        return False\n",
        "def is_token_expired(t):\n    try:\n        return check_exp(t)\n    except Exception:\n        return True\n",
        "def handle(sig, body):\n    try:\n        ok = verify_signature(sig, body)\n    except ValueError:\n        return\n    ship()\n",
        "def load_config():\n    try:\n        return read_file()\n    except OSError:\n        return True\n",
        "def validate_secret(v):\n    try:\n        key = decode(v)\n    except ValueError:\n        key = b''\n    if len(key) < 24:\n        raise ValueError(v)\n    return v\n",
        "def f(service, t):\n    try:\n        key = service.check_public_key(t)\n    except ValueError:\n        log.warning('x')\n    return use(key)\n",
        "def f(t, keys):\n    for key in keys:\n        try:\n            return verify_token(t, key)\n        except ValueError:\n            pass\n    raise ValueError(t)\n",
        "def f(t):\n    try:\n        verify_token(t)\n        return True\n    except ValueError:\n        log.warning('x')\n    return False\n",
        "def f(t):\n    try:\n        verify_token(t)\n    except ValueError:\n        log.warning('x')\n        ok = False\n    else:\n        ok = True\n    return ok\n",
        "def f(form):\n    try:\n        check_structured_write_table(form)\n    except ValueError:\n        log.warning('x')\n    return form\n",
        "def validate_entrypoints(archive):\n    try:\n        archive.read('x')\n    except KeyError:\n        return True\n    return False\n",
        "def f(t):\n    try:\n        verify_token(t)\n    except ValueError:\n        abort(401)\n    ship()\n",
        "def is_public_page(u):\n    if not settings.PAGE:\n        return True\n    return False\n",
    ],
)
def test_fail_open_passes_fail_closed_code(run: Run, code: str) -> None:
    assert reports(run, code) == []


# --- Code of the standard library, of packages and of applications ---


@pytest.mark.parametrize(
    "code",
    [
        "def f(token):\n    return token != END_ELEMENT and token not in (COMMENT, ERROR)\n",
        "from pygments.token import Literal, Name\ndef f(token):\n    return token == Literal or token in (Literal, Name.Variable)\n",
        "class Tokenizer:\n    def f(self, token):\n        return self.token == token\n",
        "def f(cur_token_, k, special_tokens, other):\n    return cur_token_ == k or k in special_tokens\n",
        "def f(suppress_tokens):\n    return -1 in suppress_tokens\n",
        "import inspect\ndef f(fn, default_signature):\n    signature = inspect.signature(fn)\n    return signature == default_signature\n",
        "import mupdf\ndef f(kind):\n    return kind == mupdf.PDF_WIDGET_TYPE_SIGNATURE\n",
        "class A:\n    def f(self, domain):\n        return domain in self._cookies\n",
        "class A:\n    def __init__(self):\n        self._loaded_secrets = {}\n        self.passwords: dict[str, str] = load()\n    def f(self, key):\n        return key in self._loaded_secrets or key in self.passwords\n",
        "class A:\n    def f(self):\n        return self.auth_header == 'Proxy-Authorization'\n",
        "def f(verify, verify_signature):\n    return verify != verify_signature\n",
        "def f(a, b):\n    return a.token == b.token + 1\n",
        "def is_valid_y(y, throw=False):\n    return y > 1\ndef f(Y):\n    is_valid_y(Y, throw=True)\n",
        "def f(Y):\n    distance.is_valid_y(Y, throw=True)\n",
        "def _check_and_set_parent(a):\n    if not a:\n        return False\n    return True\ndef f(a):\n    _check_and_set_parent(a)\n",
        "import structlog\nlogger = structlog.get_logger()\ndef f(text):\n    for token in text.split():\n        logger.debug('word %s', token)\n",
        "def _v(w) -> bool:\n    if not w:\n        raise ValueError(w)\n    return True\ndef validate_record(w) -> bool:\n    return _v(w)\ndef main(w):\n    validate_record(w)\n",
        "from contextlib import suppress\nasync def recheck(domains):\n    for domain in domains:\n        if domain.at is None:\n            with suppress(Failed):\n                await verify(domain)\n            continue\n        look(domain)\n    done()\n",
        "def _is_blocked_address(host):\n    try:\n        return not parse(host).is_global\n    except ValueError:\n        return False\n",
        "import typer\ndef check(secret_key, profile):\n    return secret_key != profile.secret_key\n",
        "def f(db, user, password_hash):\n    new_user = db.update_password(user.id, password_hash)\n    if new_user.password != password_hash:\n        raise ValueError(user)\n",
        "def f(caps, available):\n    return caps.known_token != available\n",
        "from fastapi.responses import JSONResponse\ndef f(org):\n    return JSONResponse({'encrypted_private_key': org.private_key})\n",
        "from fastapi.responses import JSONResponse\ndef f(user):\n    return JSONResponse({'private_key': user.private_key, 'kdf': user.kdf, 'kdf_iterations': 9})\n",
    ],
)
def test_passes_code_found_in_real_projects(run: Run, code: str) -> None:
    assert reports(run, code) == []


def test_skips_test_files_for_all_secret_rules(run: Run) -> None:
    code = (
        "import hashlib, hmac, jwt\n"
        "def f(password, api_key, token):\n"
        "    hmac.compare_digest(api_key, token)\n"
        "    hashlib.sha256(password.encode())\n"
        "    print(password)\n"
        "    jwt.decode(token, options={'verify_signature': False})\n"
        "    return api_key == token\n"
    )
    assert reports(run, code, "tests/test_auth.py") == []


@pytest.mark.parametrize(
    ("rule", "code"),
    [
        ("check-answer", "import hmac\ndef verify_it(a, b):\n    return hmac.compare_digest(a, b)\ndef f(a, b):\n    verify_it(a, b)\n"),
        ("password-hash", "import hashlib\ndef f(is_password, password):\n    return hashlib.sha256(password.encode()), hashlib.sha256(is_password)\n"),
        ("cipher-nonce", "from cryptography.hazmat.primitives.ciphers.aead import AESGCM\ndef f(k, d):\n    return AESGCM(k).encrypt(bytes([0] * 12), d, None)\n"),
        ("cipher-nonce", "from cryptography.hazmat.primitives.ciphers.aead import AESGCM\ndef f(k, d):\n    return AESGCM(k).encrypt(b'fixed' + b'nonce!!', d, None)\n"),
        ("cipher-nonce", "from cryptography.hazmat.primitives.ciphers.aead import AESGCM\ndef f(k, d):\n    return AESGCM(k).encrypt(b'fixed-nonce-that-is-long'[:12], d, None)\n"),
        ("cipher-nonce", "import os\nfrom cryptography.hazmat.primitives.ciphers.aead import AESGCM\ndef f(k, d, kind):\n    n = os.urandom(12)\n    c = AESGCM(k)\n    match kind:\n        case 1:\n            x = c.encrypt(n, d, None)\n        case _:\n            x = b''\n    return x + c.encrypt(n, d + d, None)\n"),
        ("safe-logs", "import logging\nasync def f(password, ok):\n    logging.info('%s', password if ok else '')\n"),
        ("secret-answer", "from fastapi.responses import JSONResponse\ndef f(user):\n    return JSONResponse([user.password_hash])\n"),
        ("secret-compare", "async def f(request, api_key):\n    return await request.json() == api_key\n"),
        ("fail-open", "def is_admin(u):\n    allowed = False\n    try:\n        allowed = lookup(u)\n    except Exception:\n        allowed = True\n    return allowed\n"),
        ("fail-open", "def handle(sig, body, kind):\n    match kind:\n        case 1:\n            try:\n                verify_signature(sig, body)\n            except ValueError:\n                pass\n            ship()\n"),
    ],
)  # fmt: skip
def test_reports_less_common_forms(run: Run, rule: str, code: str) -> None:
    assert [name for _, name in reports(run, code)] == [rule]


def test_reads_every_syntax(run: Run) -> None:
    code = """\
        import hashlib, hmac, jwt, logging
        from typing import Protocol
        token: str
        (a := b"")
        makers[0]()(password=1)
        (lambda *a, **k: a[0](*a, **k) == k[""])(*x, **y)
        class P(Protocol):
            password: str
            def verify_(self) -> "bool": ...
        type Token[T] = list[T]
        async def f[T](x, /, *xs, token: T = None, **kw) -> None:
            async with a as (b, [c, *d]), e:
                pass
            async for _ in xs: await xs[0]
            for i, (j, *k) in xs: del i
            match token:
                case {"secret": s, **rest}: pass
                case P(password=p) | [p, *_]: pass
                case _ if token == (): pass
            try:
                raise
            except* ValueError as e:
                logging.log(*xs, **kw)
            global g
            hashlib.new(*xs), hashlib.sha256(), hmac.new(*xs), jwt.decode(), jwt.encode(*xs), jwt.decode(**kw)
            return f"{token!r:>{x}}" "" == 1 == token is None
        def _(): return
        _.__ = __ == "" in [] in _s
        """
    _, _, err = run({"main.py": textwrap.dedent(code)})
    assert err == []
