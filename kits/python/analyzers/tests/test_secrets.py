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
        "def f(a, b):\n    verify_signature(a, b)\n",
        "def f(a):\n    check_token(a)\n",
        "def f(a):\n    is_valid_session(a)\n",
        "def f(a):\n    validate_request(a)\n",
        "def f(cipher, tag):\n    cipher.verify(tag)\n",
        "async def f(a):\n    await verify_token(a)\n",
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
    ],
)
def test_safe_logs_passes_safe_calls(run: Run, code: str) -> None:
    assert reports(run, code) == []


# --- 5. secret-answer ---


@pytest.mark.parametrize(
    "code",
    [
        "from fastapi.responses import JSONResponse\ndef me(user):\n    return JSONResponse({'id': user.id, 'api_key': user.api_key})\n",
        "from fastapi.responses import JSONResponse\ndef me(user):\n    return JSONResponse({'nested': {'private_key': user.private_key}})\n",
        "from fastapi.responses import JSONResponse\ndef me(password):\n    return JSONResponse(content={'password': password})\n",
        "from fastapi.responses import HTMLResponse\ndef me(secret):\n    return HTMLResponse(content=secret)\n",
        "@app.get('/me')\ndef me(user):\n    return {'id': user.id, 'password_hash': user.password_hash}\n",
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
    ],
)
def test_fail_open_passes_fail_closed_code(run: Run, code: str) -> None:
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
