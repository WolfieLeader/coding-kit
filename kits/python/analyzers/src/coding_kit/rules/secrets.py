"""The rules about secrets, tokens, cryptography and logs."""

import ast
import re
from collections.abc import Iterator

from coding_kit.names import (
    is_password,
    is_password_hash,
    is_secret,
    words,
)
from coding_kit.scope import Scope, full_name, last_name, own_nodes, scopes
from coding_kit.source import Report, Rule, Source

# --- Shared name helpers ---

_TRAILING_DIGITS = re.compile(r"(?<!\d)_?\d+$")
_LOGIN_CODE = re.compile(
    r"(?:^| )(?:[ht]?otp|passcode|"
    r"(?:[ht]?otp|one time|recovery|reset|two factor|verification) code)$"
)
_OPEN_PEMS = frozenset(
    {"ca", "cert", "certificate", "chain", "crt", "csr", "public", "root"}
)
_LABEL_WORDS = frozenset({"name", "type", "kind", "id"})
_LAST_LABEL_WORDS = frozenset(
    {
        "usage",
        "count",
        "limit",
        "path",
        "url",
        "endpoint",
        "env",
        "file",
        "prefix",
        "hash",
        "fingerprint",
        "parameter",
    }
)
_HASHED_SECRETS = frozenset(
    {"signature", "hmac", "password", "passwd", "passphrase", "pin", "otp"}
)
_PROOFS = frozenset({"accesskey", "authheader", "hmac", "signature"})
_NON_SECRET_TOKEN_QUALIFIERS = frozenset(
    {
        "page",
        "next",
        "prev",
        "previous",
        "continuation",
        "cursor",
        "sync",
        "resume",
        "scroll",
        "cancel",
        "cancellation",
        "abort",
        "ast",
        "lex",
        "lexer",
        "syntax",
        "design",
        "color",
        "theme",
        "css",
        "prompt",
        "completion",
        "idempotency",
        "first",
        "last",
        "stop",
        "max",
        "per",
    }
)
_PASSWORD_WORDS = frozenset({"password", "passwd", "passphrase", "pwd", "pw"})
_PASSWORD_FORM_WORDS = frozenset(
    {"bytes", "input", "plain", "raw", "str", "string", "text", "value"}
)
_PROGRAM_PASSWORD_PREFIXES = frozenset(
    {
        "database",
        "db",
        "dsn",
        "mysql",
        "pg",
        "postgres",
        "proxy",
        "redis",
        "service",
        "smtp",
    }
)
_DONE_WORDS = frozenset({"encrypted", "hashed", "masked", "redacted"})
_HIDES_LOG = frozenset(
    {"redact", "redacted", "mask", "masked", "hash", "hashed", "digest", "sha256"}
)
_MASKS_ONLY = frozenset({"redact", "redacted", "mask", "masked"})
_DESCRIBES_VALUE = frozenset({"name", "id", "type", "kind", "len", "length", "count"})
_FOR_THE_PAGE = frozenset({"csrf", "nosurf", "public", "publishable", "xsrf"})
_NEVER_ANSWERED = frozenset(
    {
        "authorization",
        "cookie",
        "encryptionkey",
        "jwtsecret",
        "passphrase",
        "passwd",
        "password",
        "privatekey",
        "resettoken",
        "secretkey",
        "signingkey",
        "totpsecret",
    }
)
_TOKEN_ISSUE_WORDS = frozenset(
    {
        "auth",
        "authenticate",
        "create",
        "grant",
        "issue",
        "login",
        "mint",
        "oauth",
        "refresh",
        "rotate",
        "signin",
        "token",
    }
)
_STORED_WORDS = frozenset(
    {
        "row",
        "record",
        "stored",
        "existing",
        "current",
        "saved",
        "persisted",
        "previous",
        "prev",
        "prior",
        "old",
        "last",
        "next",
        "cache",
        "cached",
    }
)
_REQUEST_WORDS = frozenset(
    {"req", "request", "body", "query", "header", "headers", "params", "form"}
)
_AGAIN_WORDS = frozenset(
    {"confirm", "confirmed", "confirmation", "repeat", "repeated", "again", "retyped"}
)
_ENUM_CLASS_RE = re.compile(
    r"^[A-Z]\w*(?:Type|Kind|Level|Status|State|Mode|Action|Enum|Role|Scope)$"
)
_FILE_SIG_RE = re.compile(
    r"^[A-Z][A-Z\d_]*(?:FILE|MAGIC|ZIP|PNG|PDF|ELF|HEADER)_SIGNATURE$"
)
_ORM_CALLS = frozenset(
    {"filter", "filter_by", "where", "having", "on", "join", "outerjoin", "select"}
)


def _strip_number(name: str) -> str:
    return _TRAILING_DIGITS.sub("", name)


def _is_login_code(name: str) -> bool:
    if not name or name[0].isupper():
        return False
    parts = words(_strip_number(name))
    return parts[0] not in {"has", "is"} and bool(_LOGIN_CODE.search(" ".join(parts)))


def _is_key_pem(name: str) -> bool:
    parts = words(name)
    return (
        len(parts) > 1
        and parts[-1] == "pem"
        and not any(part in _OPEN_PEMS for part in parts)
    )


def _is_secret_hash(name: str) -> bool:
    if is_password_hash(name):
        return True
    parts = words(_strip_number(name))
    return (
        len(parts) > 1
        and parts[0] not in {"has", "is"}
        and parts[-1] == "hash"
        and any(part in _HASHED_SECRETS for part in parts[:-1])
    )


def _log_secret_name(name: str) -> bool:
    return (
        is_secret(name)
        or is_password_hash(name)
        or _is_login_code(name)
        or _is_key_pem(name)
    )


def _compare_secret_name(name: str) -> bool:
    base = _strip_number(name)
    parts = words(base)
    if not parts:
        return False
    if (
        parts[-1] == "token"
        and len(parts) > 1
        and parts[-2] in _NON_SECRET_TOKEN_QUALIFIERS
    ):
        return False
    if len(parts) > 1 and parts[-1] in _LAST_LABEL_WORDS:
        return _is_secret_hash(base)
    if parts[-1] in _PROOFS or "".join(parts[-2:]) in _PROOFS:
        return parts[0] not in {"has", "is"}
    if len(parts) >= 2 and parts[-1] in _LABEL_WORDS:
        return False
    return is_secret(base) or _is_login_code(base) or _is_secret_hash(base)


def _is_password_input_name(name: str) -> bool:
    parts = words(name)
    if not parts or parts[0] in {"has", "is"}:
        return False
    if any(part in _DONE_WORDS or part in _PROGRAM_PASSWORD_PREFIXES for part in parts):
        return False
    while len(parts) > 1 and parts[-1] in _PASSWORD_FORM_WORDS:
        parts = parts[:-1]
    return (
        parts[-1] in _PASSWORD_WORDS
        or parts[-1] in {"pin", "passcode"}
        or is_password("_".join(parts))
    )


def _str_const(node: ast.AST | None) -> str | None:
    if isinstance(node, ast.Constant) and isinstance(node.value, str):
        return node.value
    return None


def _unwrap_await(node: ast.AST) -> ast.AST:
    return node.value if isinstance(node, ast.Await) else node


def _callee_name(call: ast.Call) -> str | None:
    match call.func:
        case ast.Name(id=name) | ast.Attribute(attr=name):
            return name
        case _:
            return None


def _assign_targets(node: ast.AST) -> Iterator[tuple[str, ast.expr]]:
    match node:
        case ast.Assign(targets=[ast.Name(id=name)], value=value):
            yield name, value
        case ast.AnnAssign(target=ast.Name(id=name), value=value) if value is not None:
            yield name, value


# --- Rule 1: check-answer ---

_CHECK_ANSWER_MSG = (
    "nobody reads the answer of this check, so the code goes on when it fails: "
    "branch on it, or return its answer"
)
_CHECK_FULL_NAMES = frozenset({"hmac.compare_digest", "secrets.compare_digest"})
_CHECK_PREFIXES = ("verify_", "check_", "is_valid_", "validate_")
_CHECK_EXCLUDED = frozenset({"check_call", "check_output", "check_returncode"})
_CHECK_EXACT = frozenset({"compare_digest", "is_valid", "verify"})


def _is_dropped_check_call(call: ast.Call, imported: dict[str, str]) -> bool:
    resolved = full_name(call.func, imported)
    if resolved in _CHECK_FULL_NAMES:
        return True
    name = _callee_name(call)
    if not name or name in _CHECK_EXCLUDED:
        return False
    return name in _CHECK_EXACT or name.startswith(_CHECK_PREFIXES)


def _check_answer(source: Source) -> Iterator[Report]:
    if source.is_test:
        return
    for scope in scopes(source.tree):
        for node in own_nodes(scope):
            if isinstance(node, ast.Expr):
                inner = _unwrap_await(node.value)
                if isinstance(inner, ast.Call) and _is_dropped_check_call(
                    inner, source.imports
                ):
                    yield source.at(inner, _CHECK_ANSWER_MSG)


CHECK_ANSWER = Rule(
    "check-answer",
    "a verification or constant-time check whose answer nobody reads",
    _check_answer,
)


# --- Rule 2: cipher-nonce ---

_CIPHER_NONCE_MSG = (
    "reusing a fixed, zeroed or repeated nonce breaks authenticated encryption: "
    "generate a fresh random nonce for every message with os.urandom(12)"
)
_AEAD_CLASSES = frozenset(
    {"AESGCM", "AESCCM", "AESOCB3", "AESSIV", "ChaCha20Poly1305", "SecretBox"}
)
_NONCE_MODES = frozenset({"GCM", "CTR", "CBC", "CFB", "OFB", "OCB", "CCM"})
_CIPHER_NEW_OWNERS = frozenset({"AES", "ChaCha20", "ChaCha20_Poly1305"})


def _is_fixed_bytes(node: ast.AST | None, fixed_vars: set[str]) -> bool:
    match node:
        case ast.Constant(value=bytes() | str()):
            return True
        case ast.Name(id=name):
            return name in fixed_vars
        case ast.BinOp(op=ast.Mult(), left=left, right=right):
            return (
                isinstance(left, ast.Constant)
                and isinstance(left.value, bytes | str)
                and isinstance(right, ast.Constant)
                and isinstance(right.value, int)
            ) or (
                isinstance(right, ast.Constant)
                and isinstance(right.value, bytes | str)
                and isinstance(left, ast.Constant)
                and isinstance(left.value, int)
            )
        case ast.Call(func=ast.Name(id="bytes" | "bytearray"), args=args):
            if not args:
                return True
            first = args[0]
            if isinstance(first, ast.Constant) and isinstance(
                first.value, int | str | bytes
            ):
                return True
            if isinstance(first, ast.List | ast.Tuple):
                return all(isinstance(elt, ast.Constant) for elt in first.elts)
            return False
        case ast.Call(
            func=ast.Attribute(value=owner, attr="encode" | "fromhex" | "ljust")
        ):
            return _is_fixed_bytes(owner, fixed_vars) or (
                isinstance(owner, ast.Name)
                and owner.id in {"bytes", "bytearray"}
                and bool(node.args)
                and _is_fixed_bytes(node.args[0], fixed_vars)
            )
        case _:
            return False


def _is_aead_ctor(node: ast.AST) -> bool:
    if not isinstance(node, ast.Call):
        return False
    name = _callee_name(node)
    return name in _AEAD_CLASSES


def _cipher_nonce_arg(call: ast.Call, ciphers: set[str]) -> ast.expr | None:
    name = _callee_name(call)
    match call.func:
        case ast.Attribute(value=owner, attr="encrypt"):
            is_cipher = _is_aead_ctor(owner) or (
                isinstance(owner, ast.Name)
                and (
                    owner.id in ciphers
                    or any(
                        word in {"aead", "aes", "chacha", "cipher", "gcm"}
                        for word in words(owner.id)
                    )
                )
            )
            if not is_cipher:
                return None
            for kw in call.keywords:
                if kw.arg in {"nonce", "iv"}:
                    return kw.value
            return call.args[0] if call.args else None
        case ast.Attribute(value=ast.Name(id=owner), attr="new") if (
            owner in _CIPHER_NEW_OWNERS
        ):
            for kw in call.keywords:
                if kw.arg in {"nonce", "iv"}:
                    return kw.value
            return None
        case _ if name in _NONCE_MODES and call.args:
            return call.args[0]
        case _:
            return None


def _check_cipher_nonce(source: Source) -> Iterator[Report]:
    if source.is_test:
        return
    # Module-level nonces (even from os.urandom) are fixed across calls inside functions.
    module_vars: set[str] = set()
    module_ciphers: set[str] = set()
    for node in own_nodes(source.tree):
        for name, value in _assign_targets(node):
            module_vars.add(name)
            if _is_aead_ctor(value):
                module_ciphers.add(name)

    for scope in scopes(source.tree):
        is_module = isinstance(scope, ast.Module)
        fixed: set[str] = set() if is_module else set(module_vars)
        ciphers: set[str] = set(module_ciphers)
        used_nonces: set[str] = set()
        for node in own_nodes(scope):
            for name, value in _assign_targets(node):
                if _is_aead_ctor(value):
                    ciphers.add(name)
                if _is_fixed_bytes(value, fixed):
                    fixed.add(name)
                else:
                    fixed.discard(name)
                used_nonces.discard(name)
            if isinstance(node, ast.Call):
                nonce = _cipher_nonce_arg(node, ciphers)
                if nonce is None:
                    continue
                is_reused = isinstance(nonce, ast.Name) and nonce.id in used_nonces
                if _is_fixed_bytes(nonce, fixed) or is_reused:
                    yield source.at(node, _CIPHER_NONCE_MSG)
                elif isinstance(nonce, ast.Name):
                    used_nonces.add(nonce.id)


CIPHER_NONCE = Rule(
    "cipher-nonce",
    "a fixed, zeroed or repeated nonce passed to an AEAD cipher",
    _check_cipher_nonce,
)


# --- Rule 3: password-hash ---

_PASSWORD_HASH_MSG = (
    "this hash is made to be fast, so a leaked table lets a GPU try billions of "
    "passwords a second: use Argon2, scrypt, bcrypt or PBKDF2"
)
_FAST_HASHLIB = frozenset(
    {
        "hashlib.sha256",
        "hashlib.sha512",
        "hashlib.sha384",
        "hashlib.sha224",
        "hashlib.sha3_256",
        "hashlib.sha3_512",
        "hashlib.sha3_384",
        "hashlib.sha3_224",
        "hashlib.blake2b",
        "hashlib.blake2s",
        "hashlib.md5",
        "hashlib.sha1",
        "blake3.blake3",
    }
)
_FAST_HASH_ALGS = frozenset(
    {
        "sha256",
        "sha-256",
        "sha512",
        "sha-512",
        "sha384",
        "sha-384",
        "sha224",
        "sha-224",
        "sha3_256",
        "sha3_512",
        "sha3_384",
        "sha3_224",
        "blake2b",
        "blake2s",
        "blake3",
        "md5",
        "sha1",
        "sha-1",
    }
)
_SLOW_HASH_NAMES = frozenset(
    {"scrypt", "pbkdf2_hmac", "pbkdf2", "hashpw", "argon2", "hash_password"}
)


def _is_fast_hash_ctor(call: ast.Call, imported: dict[str, str]) -> bool:
    resolved = full_name(call.func, imported)
    if resolved in _FAST_HASHLIB:
        return True
    if resolved == "hashlib.new" and call.args:
        alg = _str_const(call.args[0])
        return alg is not None and alg.lower() in _FAST_HASH_ALGS
    return False


def _expr_holds_password(node: ast.AST | None, pw_vars: set[str]) -> bool:
    match node:
        case ast.Name(id=name):
            return name in pw_vars or _is_password_input_name(name)
        case ast.Attribute(attr=name):
            return _is_password_input_name(name)
        case ast.Subscript(slice=ast.Constant(value=str(name))):
            return _is_password_input_name(name)
        case ast.Call(
            func=ast.Attribute(value=owner, attr="encode" | "strip" | "lower" | "upper")
        ):
            return _expr_holds_password(owner, pw_vars)
        case ast.Call(
            func=ast.Name(id="bytes" | "str" | "bytearray"), args=[first, *_]
        ):
            return _expr_holds_password(first, pw_vars)
        case ast.BinOp(op=ast.Add(), left=left, right=right):
            return _expr_holds_password(left, pw_vars) or _expr_holds_password(
                right, pw_vars
            )
        case ast.JoinedStr(values=values):
            return any(
                isinstance(v, ast.FormattedValue)
                and _expr_holds_password(v.value, pw_vars)
                for v in values
            )
        case _:
            return False


def _scope_has_slow_hash(scope: Scope) -> bool:
    for node in own_nodes(scope):
        if isinstance(node, ast.Call):
            name = _callee_name(node)
            if name and (
                name.lower() in _SLOW_HASH_NAMES
                or any(
                    kdf in name.lower()
                    for kdf in ("argon2", "bcrypt", "scrypt", "pbkdf2")
                )
            ):
                return True
    return False


def _check_password_hash(source: Source) -> Iterator[Report]:
    if source.is_test:
        return
    for scope in scopes(source.tree):
        if _scope_has_slow_hash(scope):
            continue
        pw_vars: set[str] = set()
        hashers: set[str] = set()
        for node in own_nodes(scope):
            for name, value in _assign_targets(node):
                if _expr_holds_password(value, pw_vars):
                    pw_vars.add(name)
                else:
                    pw_vars.discard(name)
                if isinstance(value, ast.Call) and _is_fast_hash_ctor(
                    value, source.imports
                ):
                    hashers.add(name)
                else:
                    hashers.discard(name)
            if not isinstance(node, ast.Call):
                continue
            if _is_fast_hash_ctor(node, source.imports):
                # hashlib.new("sha256", password) takes data at index 1; hashlib.sha256(password) at index 0.
                start = (
                    1 if full_name(node.func, source.imports) == "hashlib.new" else 0
                )
                args = [
                    *node.args[start:],
                    *(kw.value for kw in node.keywords if kw.arg == "data"),
                ]
                if any(_expr_holds_password(arg, pw_vars) for arg in args):
                    yield source.at(node, _PASSWORD_HASH_MSG)
            elif (
                isinstance(node.func, ast.Attribute)
                and node.func.attr == "update"
                and isinstance(node.func.value, ast.Name)
                and node.func.value.id in hashers
                and any(_expr_holds_password(arg, pw_vars) for arg in node.args)
            ):
                yield source.at(node, _PASSWORD_HASH_MSG)


PASSWORD_HASH = Rule(
    "password-hash",
    "hashing a password with a fast hash instead of Argon2, scrypt, bcrypt or PBKDF2",
    _check_password_hash,
)


# --- Rule 4: safe-logs ---

_SAFE_LOGS_MSG = (
    "this log line can write a secret, raw headers, a raw URL or a request body: "
    "leave it out, or log only the safe fields you need"
)
_LOG_METHODS = frozenset(
    {
        "debug",
        "info",
        "warning",
        "warn",
        "error",
        "critical",
        "exception",
        "fatal",
        "log",
        "bind",
    }
)
_SENSITIVE_HEADERS = frozenset(
    {
        "authorization",
        "proxy-authorization",
        "cookie",
        "set-cookie",
        "x-api-key",
        "x-auth-token",
        "x-csrf-token",
        "x-session-token",
    }
)
_BODY_METHODS = frozenset({"body", "json", "form", "text"})
_CLI_IMPORTS = frozenset({"argparse", "click", "typer"})


def _is_cli_file(source: Source) -> bool:
    if any(mod.partition(".")[0] in _CLI_IMPORTS for mod in source.imports.values()):
        return True
    for node in source.tree.body:
        if (
            isinstance(node, ast.If)
            and isinstance(node.test, ast.Compare)
            and isinstance(node.test.left, ast.Name)
            and node.test.left.id == "__name__"
        ):
            return True
    return False


def _is_logger_ctor(node: ast.AST, imported: dict[str, str]) -> bool:
    if not isinstance(node, ast.Call):
        return False
    resolved = full_name(node.func, imported)
    return resolved in {
        "logging.getLogger",
        "structlog.get_logger",
        "structlog.getLogger",
    }


def _is_log_call(
    call: ast.Call, imported: dict[str, str], loggers: set[str], is_cli: bool
) -> bool:
    if isinstance(call.func, ast.Name) and call.func.id == "print":
        return not is_cli
    resolved = full_name(call.func, imported)
    if resolved and resolved.startswith(("logging.", "structlog.")):
        method = resolved.rpartition(".")[2]
        return method in _LOG_METHODS
    if isinstance(call.func, ast.Attribute) and call.func.attr in _LOG_METHODS:
        owner = last_name(call.func.value)
        if owner in loggers:
            return True
        if owner and any(word in {"log", "logger"} for word in words(owner)):
            return True
    return False


def _is_request_expr(node: ast.AST) -> bool:
    name = last_name(node)
    return name in {"req", "request"}


def _is_whole_headers(node: ast.AST) -> bool:
    if isinstance(node, ast.Attribute) and node.attr == "headers":
        return _is_request_expr(node.value)
    if isinstance(node, ast.Call):
        if (
            isinstance(node.func, ast.Name)
            and node.func.id in {"dict", "list", "str"}
            and node.args
        ):
            return _is_whole_headers(node.args[0])
        if (
            isinstance(node.func, ast.Attribute)
            and node.func.attr in {"items", "copy", "raw"}
            and _is_whole_headers(node.func.value)
        ):
            return True
    return False


def _is_sensitive_header_or_cookie(node: ast.AST) -> bool:
    if isinstance(node, ast.Attribute) and node.attr == "cookies":
        return _is_request_expr(node.value)
    if isinstance(node, ast.Call) and isinstance(node.func, ast.Attribute):
        if node.func.attr == "get" and node.args:
            owner = node.func.value
            if isinstance(owner, ast.Attribute) and owner.attr == "cookies":
                return _is_request_expr(owner.value)
            if _is_whole_headers(owner):
                header = _str_const(node.args[0])
                return header is not None and (
                    header.lower() in _SENSITIVE_HEADERS or is_secret(header)
                )
    if isinstance(node, ast.Subscript) and _is_whole_headers(node.value):
        header = _str_const(node.slice)
        return header is not None and (
            header.lower() in _SENSITIVE_HEADERS or is_secret(header)
        )
    return False


def _is_raw_url(node: ast.AST) -> bool:
    if (
        isinstance(node, ast.Call)
        and isinstance(node.func, ast.Name)
        and node.func.id == "str"
    ):
        return bool(node.args) and _is_raw_url(node.args[0])
    if isinstance(node, ast.Attribute):
        if node.attr == "url" and _is_request_expr(node.value):
            return True
        if node.attr in {"query", "query_params"} and (
            _is_request_expr(node.value) or _is_raw_url(node.value)
        ):
            return True
    return False


def _is_body_read(node: ast.AST) -> bool:
    inner = _unwrap_await(node)
    return (
        isinstance(inner, ast.Call)
        and isinstance(inner.func, ast.Attribute)
        and inner.func.attr in _BODY_METHODS
        and _is_request_expr(inner.func.value)
    )


def _is_environ(node: ast.AST, imported: dict[str, str]) -> bool:
    if full_name(node, imported) == "os.environ":
        return True
    if isinstance(node, ast.Call):
        if (
            isinstance(node.func, ast.Name)
            and node.func.id in {"dict", "str"}
            and node.args
        ):
            return _is_environ(node.args[0], imported)
        if isinstance(node.func, ast.Attribute) and node.func.attr == "copy":
            return _is_environ(node.func.value, imported)
    return False


def _hides_in_log(node: ast.AST, is_pw_hash: bool) -> bool:
    if isinstance(node, ast.Constant):
        return True
    if isinstance(node, ast.Attribute) and node.attr in _DESCRIBES_VALUE:
        return True
    if isinstance(node, ast.Call):
        if isinstance(node.func, ast.Name) and node.func.id == "len":
            return True
        callee = _callee_name(node)
        if callee:
            hiding = _MASKS_ONLY if is_pw_hash else _HIDES_LOG
            # `hash_map.get("token")` has callee `get`, not `hash`.
            if any(part in hiding for part in words(callee)):
                return True
    return False


def _value_leaks_in_log(
    node: ast.AST,
    imported: dict[str, str],
    secret_vars: set[str],
    body_vars: set[str],
    env_vars: set[str],
) -> bool:
    if (
        _is_whole_headers(node)
        or _is_sensitive_header_or_cookie(node)
        or _is_raw_url(node)
        or _is_body_read(node)
        or _is_environ(node, imported)
    ):
        return True
    match node:
        case ast.Name(id=name):
            if name in body_vars or name in env_vars or name in secret_vars:
                return True
            return name.lower() != "token" and _log_secret_name(name)
        case ast.Attribute(attr=name):
            if name in _DESCRIBES_VALUE:
                return False
            return name.lower() != "token" and _log_secret_name(name)
        case ast.JoinedStr(values=values):
            return any(
                isinstance(v, ast.FormattedValue)
                and _value_leaks_in_log(
                    v.value, imported, secret_vars, body_vars, env_vars
                )
                for v in values
            )
        case ast.Call():
            if _hides_in_log(node, False):
                return False
            # `str(x)` or `unmask(token)`
            return any(
                _value_leaks_in_log(arg, imported, secret_vars, body_vars, env_vars)
                for arg in node.args
            )
        case _:
            return False


def _log_entry_leaks(
    key: str | None,
    value: ast.AST,
    imported: dict[str, str],
    secret_vars: set[str],
    body_vars: set[str],
    env_vars: set[str],
) -> bool:
    if key is not None and _log_secret_name(key):
        is_pw_hash = is_password_hash(key)
        if not _hides_in_log(value, is_pw_hash):
            return True
    return _value_leaks_in_log(value, imported, secret_vars, body_vars, env_vars)


def _log_call_leaks(
    call: ast.Call,
    imported: dict[str, str],
    secret_vars: set[str],
    body_vars: set[str],
    env_vars: set[str],
) -> bool:
    for kw in call.keywords:
        if kw.arg is None and isinstance(kw.value, ast.Dict):
            for k, v in zip(kw.value.keys, kw.value.values, strict=True):
                if _log_entry_leaks(
                    _str_const(k), v, imported, secret_vars, body_vars, env_vars
                ):
                    return True
        elif kw.arg == "extra" and isinstance(kw.value, ast.Dict):
            for k, v in zip(kw.value.keys, kw.value.values, strict=True):
                if _log_entry_leaks(
                    _str_const(k), v, imported, secret_vars, body_vars, env_vars
                ):
                    return True
        elif _log_entry_leaks(
            kw.arg, kw.value, imported, secret_vars, body_vars, env_vars
        ):
            return True
    for arg in call.args:
        if _value_leaks_in_log(arg, imported, secret_vars, body_vars, env_vars):
            return True
    return False


def _check_safe_logs(source: Source) -> Iterator[Report]:
    if source.is_test:
        return
    is_cli = _is_cli_file(source)
    loggers: set[str] = set()
    for node in own_nodes(source.tree):
        for name, value in _assign_targets(node):
            if _is_logger_ctor(value, source.imports):
                loggers.add(name)

    for scope in scopes(source.tree):
        secret_vars: set[str] = set()
        body_vars: set[str] = set()
        env_vars: set[str] = set()
        local_loggers = set(loggers)
        for node in own_nodes(scope):
            for name, value in _assign_targets(node):
                if _is_logger_ctor(value, source.imports):
                    local_loggers.add(name)
                if _is_body_read(value):
                    body_vars.add(name)
                else:
                    body_vars.discard(name)
                if _is_environ(value, source.imports):
                    env_vars.add(name)
                else:
                    env_vars.discard(name)
                if _value_leaks_in_log(
                    value, source.imports, secret_vars, set(), set()
                ):
                    secret_vars.add(name)
                else:
                    secret_vars.discard(name)
            if isinstance(node, ast.Call) and _is_log_call(
                node, source.imports, local_loggers, is_cli
            ):
                if _log_call_leaks(
                    node, source.imports, secret_vars, body_vars, env_vars
                ):
                    yield source.at(node, _SAFE_LOGS_MSG)


SAFE_LOGS = Rule(
    "safe-logs",
    "logging a secret, raw headers, a raw URL or a request body",
    _check_safe_logs,
)


# --- Rule 5: secret-answer ---

_SECRET_ANSWER_MSG = (
    "this HTTP response sends a secret or password hash to the caller: "
    "leave it out, or return only the fields the caller needs"
)
_TEXT_RESPONSES = frozenset({"PlainTextResponse", "HTMLResponse", "Response"})
_JSON_RESPONSES = frozenset({"JSONResponse", "ORJSONResponse", "UJSONResponse"})
_ROUTE_DECORATORS = frozenset(
    {"get", "post", "put", "patch", "delete", "head", "options", "api_route", "route"}
)


def _is_for_the_page(name: str) -> bool:
    return any(part in _FOR_THE_PAGE for part in words(name))


def _is_never_answered(name: str) -> bool:
    if is_password(name) or is_password_hash(name) or _is_secret_hash(name):
        return True
    parts = words(name)
    return (
        any(part in _NEVER_ANSWERED for part in parts)
        or "".join(parts[-2:]) in _NEVER_ANSWERED
    )


def _is_token_issue_fn(scope: Scope) -> bool:
    if isinstance(scope, ast.Module):
        return False
    return any(part in _TOKEN_ISSUE_WORDS for part in words(scope.name))


def _is_route_handler(scope: Scope) -> bool:
    if isinstance(scope, ast.Module):
        return False
    for dec in scope.decorator_list:
        if isinstance(dec, ast.Call) and _callee_name(dec) in _ROUTE_DECORATORS:
            return True
    return False


def _dict_leaks_secret(mapping: ast.Dict, allow_issued_token: bool) -> bool:
    has_token_type = any(
        _str_const(k) in {"token_type", "tokenType"} for k in mapping.keys
    )
    allow_token = allow_issued_token or has_token_type
    for k, v in zip(mapping.keys, mapping.values, strict=True):
        if isinstance(v, ast.Constant):
            continue
        key = _str_const(k)
        val_name = last_name(v)
        for candidate in (key, val_name):
            if not candidate or _is_for_the_page(candidate):
                continue
            if _is_never_answered(candidate):
                return True
            if is_secret(candidate) and not allow_token:
                return True
        if isinstance(v, ast.Dict) and _dict_leaks_secret(v, allow_token):
            return True
    return False


def _bare_response_leaks(value: ast.AST) -> bool:
    if isinstance(value, ast.Constant):
        return False
    name = last_name(value)
    if not name or _is_for_the_page(name):
        return False
    return is_secret(name) or is_password(name) or is_password_hash(name)


def _check_secret_answer(source: Source) -> Iterator[Report]:
    if source.is_test:
        return
    for scope in scopes(source.tree):
        allow_token = _is_token_issue_fn(scope)
        is_route = _is_route_handler(scope)
        for node in own_nodes(scope):
            if isinstance(node, ast.Call):
                callee = _callee_name(node)
                if callee in _JSON_RESPONSES:
                    payload = (
                        node.args[0]
                        if node.args
                        else next(
                            (kw.value for kw in node.keywords if kw.arg == "content"),
                            None,
                        )
                    )
                    if isinstance(payload, ast.Dict) and _dict_leaks_secret(
                        payload, allow_token
                    ):
                        yield source.at(node, _SECRET_ANSWER_MSG)
                elif callee in _TEXT_RESPONSES:
                    payload = (
                        node.args[0]
                        if node.args
                        else next(
                            (kw.value for kw in node.keywords if kw.arg == "content"),
                            None,
                        )
                    )
                    if payload is not None and _bare_response_leaks(payload):
                        yield source.at(node, _SECRET_ANSWER_MSG)
            elif (
                is_route
                and isinstance(node, ast.Return)
                and isinstance(node.value, ast.Dict)
                and _dict_leaks_secret(node.value, allow_token)
            ):
                yield source.at(node, _SECRET_ANSWER_MSG)


SECRET_ANSWER = Rule(
    "secret-answer",
    "sending a password, its hash or a bare secret in an HTTP response",
    _check_secret_answer,
)


# --- Rule 6: secret-compare ---

_SECRET_COMPARE_MSG = (
    "compare secrets in constant time with hmac.compare_digest: "
    "== and in stop at the first byte that differs, leaking timing information"
)
_CUTS_TEXT_METHODS = frozenset(
    {"split", "rsplit", "splitlines", "findall", "tokenize", "parse", "lex"}
)
_SET_TYPES = frozenset(
    {"set", "frozenset", "dict", "Mapping", "MutableMapping", "Set", "AbstractSet"}
)


def _is_none_or_empty_or_magic(node: ast.AST) -> bool:
    match node:
        case ast.Constant(value=None | "" | b"" | bool() | int() | float()):
            return True
        case ast.Constant(value=bytes(raw)) if len(raw) <= 4:
            return True
        case ast.Name(id=name) if _FILE_SIG_RE.match(name):
            return True
        case ast.Attribute(value=ast.Name(id=owner), attr=attr) if _ENUM_CLASS_RE.match(
            owner
        ) or (owner[:1].isupper() and attr.isupper()):
            return True
        case _:
            return False


def _is_orm_filter_expr(node: ast.AST) -> bool:
    return (
        isinstance(node, ast.Attribute)
        and isinstance(node.value, ast.Name)
        and bool(node.value.id)
        and node.value.id[0].isupper()
        and not node.value.id.isupper()
    )


def _is_hmac_expr(node: ast.AST, imported: dict[str, str], hmac_vars: set[str]) -> bool:
    match node:
        case ast.Name(id=name):
            return name in hmac_vars
        case ast.Call():
            resolved = full_name(node.func, imported)
            if resolved in {"hmac.new", "hmac.digest"}:
                return True
            if isinstance(node.func, ast.Attribute) and node.func.attr in {
                "digest",
                "hexdigest",
                "decode",
            }:
                return _is_hmac_expr(node.func.value, imported, hmac_vars)
            return False
        case _:
            return False


def _is_cut_from_text(node: ast.AST) -> bool:
    return isinstance(node, ast.Call) and _callee_name(node) in _CUTS_TEXT_METHODS


def _is_set_annotation(ann: ast.AST | None) -> bool:
    match ann:
        case ast.Name(id=name):
            return name in _SET_TYPES
        case ast.Subscript(value=ast.Name(id=name)):
            return name in _SET_TYPES
        case _:
            return False


def _is_set_expr(node: ast.AST) -> bool:
    if isinstance(node, ast.Set | ast.Dict):
        return True
    return (
        isinstance(node, ast.Call)
        and isinstance(node.func, ast.Name)
        and node.func.id
        in {
            "set",
            "frozenset",
            "dict",
        }
    )


def _list_secret_singular(
    node: ast.AST, cut_vars: set[str], set_vars: set[str]
) -> str | None:
    if isinstance(node, ast.Name) and (node.id in cut_vars or node.id in set_vars):
        return None
    name = last_name(node)
    if not name or not name.endswith("s"):
        return None
    singular = name[:-1]
    return singular if _compare_secret_name(singular) else None


def _is_same_object_fields(left: ast.AST, right: ast.AST) -> bool:
    return (
        isinstance(left, ast.Attribute)
        and isinstance(right, ast.Attribute)
        and ast.dump(left.value) == ast.dump(right.value)
    )


def _is_typed_twice(left: ast.AST, right: ast.AST) -> bool:
    if not (isinstance(left, ast.Name) and isinstance(right, ast.Name)):
        return False
    a, b = left.id, right.id
    if a != b and _strip_number(a) == _strip_number(b):
        if any(w in _PASSWORD_WORDS for w in words(_strip_number(a))):
            return True
    both = words(a) + words(b)
    return any(w in _PASSWORD_WORDS for w in both) and any(
        w in _AGAIN_WORDS for w in both
    )


def _is_stored_pair(left: ast.AST, right: ast.AST, op: ast.cmpop) -> bool:
    if not (isinstance(left, ast.Attribute) and isinstance(right, ast.Attribute)):
        return False
    if left.attr != right.attr:
        return False
    if any(w in _PASSWORD_WORDS for w in words(left.attr)):
        return False
    left_owner = words(last_name(left.value) or "")
    right_owner = words(last_name(right.value) or "")
    if any(w in _REQUEST_WORDS for w in left_owner + right_owner):
        return False
    if isinstance(op, ast.NotEq | ast.Eq):
        return any(w in _STORED_WORDS for w in left_owner) and any(
            w in _STORED_WORDS for w in right_owner
        )
    return False


def _operand_secret(
    node: ast.AST,
    imported: dict[str, str],
    hmac_vars: set[str],
    cut_vars: set[str],
    set_vars: set[str],
    aliases: dict[str, str],
) -> bool:
    if _is_hmac_expr(node, imported, hmac_vars):
        return True
    if _is_sensitive_header_or_cookie(node):
        return True
    if isinstance(node, ast.Subscript):
        if _list_secret_singular(node.value, cut_vars, set_vars) is not None:
            return True
    if isinstance(node, ast.Name) and node.id in aliases:
        return _compare_secret_name(aliases[node.id])
    name = last_name(node)
    return name is not None and _compare_secret_name(name)


def _collect_orm_compare_ids(scope: Scope) -> set[int]:
    orm_ids: set[int] = set()
    for node in own_nodes(scope):
        if isinstance(node, ast.Call) and _callee_name(node) in _ORM_CALLS:
            for arg in node.args:
                for inner in ast.walk(arg):
                    if isinstance(inner, ast.Compare):
                        orm_ids.add(id(inner))
    return orm_ids


def _check_compare(
    node: ast.Compare,
    imported: dict[str, str],
    hmac_vars: set[str],
    cut_vars: set[str],
    set_vars: set[str],
    aliases: dict[str, str],
    orm_ids: set[int],
) -> bool:
    if id(node) in orm_ids:
        return False
    left = node.left
    for op, right in zip(node.ops, node.comparators, strict=True):
        if isinstance(op, ast.Eq | ast.NotEq):
            if (
                _is_none_or_empty_or_magic(left)
                or _is_none_or_empty_or_magic(right)
                or _is_orm_filter_expr(left)
                or _is_orm_filter_expr(right)
                or _is_same_object_fields(left, right)
                or _is_typed_twice(left, right)
                or _is_stored_pair(left, right, op)
            ):
                left = right
                continue
            if _operand_secret(
                left, imported, hmac_vars, cut_vars, set_vars, aliases
            ) or _operand_secret(
                right, imported, hmac_vars, cut_vars, set_vars, aliases
            ):
                return True
        elif isinstance(op, ast.In | ast.NotIn):
            if _is_none_or_empty_or_magic(left):
                left = right
                continue
            sought_words = words(last_name(left) or "")
            if sought_words and sought_words[-1] in _LABEL_WORDS:
                left = right
                continue
            if isinstance(right, ast.List | ast.Tuple):
                if any(
                    _operand_secret(
                        elt, imported, hmac_vars, cut_vars, set_vars, aliases
                    )
                    for elt in right.elts
                ):
                    return True
            elif _list_secret_singular(right, cut_vars, set_vars) is not None:
                return True
        left = right
    return False


def _check_secret_compare(source: Source) -> Iterator[Report]:
    if source.is_test:
        return
    for scope in scopes(source.tree):
        hmac_vars: set[str] = set()
        cut_vars: set[str] = set()
        set_vars: set[str] = set()
        aliases: dict[str, str] = {}
        if not isinstance(scope, ast.Module):
            all_args = [
                *scope.args.posonlyargs,
                *scope.args.args,
                *scope.args.kwonlyargs,
            ]
            for arg in all_args:
                if _is_set_annotation(arg.annotation):
                    set_vars.add(arg.arg)
        orm_ids = _collect_orm_compare_ids(scope)
        for node in own_nodes(scope):
            for name, value in _assign_targets(node):
                if _is_hmac_expr(value, source.imports, hmac_vars):
                    hmac_vars.add(name)
                else:
                    hmac_vars.discard(name)
                if _is_cut_from_text(value):
                    cut_vars.add(name)
                else:
                    cut_vars.discard(name)
                if _is_set_expr(value):
                    set_vars.add(name)
                else:
                    set_vars.discard(name)
            if isinstance(node, ast.Match):
                subj_name = last_name(node.subject)
                if subj_name:
                    for case in node.cases:
                        if isinstance(case.pattern, ast.MatchAs) and case.pattern.name:
                            aliases[case.pattern.name] = subj_name
            if isinstance(node, ast.Compare) and _check_compare(
                node,
                source.imports,
                hmac_vars,
                cut_vars,
                set_vars,
                aliases,
                orm_ids,
            ):
                yield source.at(node, _SECRET_COMPARE_MSG)


SECRET_COMPARE = Rule(
    "secret-compare",
    "comparing a secret with ==, != or in instead of hmac.compare_digest",
    _check_secret_compare,
)


# --- Rule 7: token-check ---

_TOKEN_UNVERIFIED_MSG = (
    "this reads a JWT without checking its signature or expiration, so anyone can "
    "forge one: verify it with the issuer's key and an explicit algorithms list"
)
_TOKEN_ENDLESS_MSG = (
    "this JWT has no expiration claim (exp), so a stolen token works forever: "
    "add an exp timestamp to the payload"
)
_UNVERIFIED_FN_RE = re.compile(
    r"insecure|unsafe|unverified|without_verif", re.IGNORECASE
)


def _kwarg(call: ast.Call, name: str) -> ast.expr | None:
    return next((kw.value for kw in call.keywords if kw.arg == name), None)


def _dict_bool_entry(node: ast.AST | None, key: str) -> bool | None:
    if not isinstance(node, ast.Dict):
        return None
    for k, v in zip(node.keys, node.values, strict=True):
        if (
            _str_const(k) == key
            and isinstance(v, ast.Constant)
            and isinstance(v.value, bool)
        ):
            return v.value
    return None


def _algorithms_has_none(node: ast.AST | None) -> bool:
    if isinstance(node, ast.List | ast.Tuple | ast.Set):
        return any((_str_const(elt) or "").lower() == "none" for elt in node.elts)
    return (_str_const(node) or "").lower() == "none"


def _is_jwt_decode(call: ast.Call, imported: dict[str, str]) -> bool:
    resolved = full_name(call.func, imported)
    return resolved in {"jwt.decode", "jose.jwt.decode"}


def _is_jwt_unverified_decode(call: ast.Call, imported: dict[str, str]) -> bool:
    resolved = full_name(call.func, imported)
    if resolved in {"jose.jwt.get_unverified_claims", "jwt.get_unverified_claims"}:
        return True
    if not _is_jwt_decode(call, imported):
        return False
    opts = _kwarg(call, "options")
    return _dict_bool_entry(opts, "verify_signature") is False


def _is_jwt_verified_decode(call: ast.Call, imported: dict[str, str]) -> bool:
    if not _is_jwt_decode(call, imported):
        return False
    opts = _kwarg(call, "options")
    if _dict_bool_entry(opts, "verify_signature") is False:
        return False
    algs = _kwarg(call, "algorithms")
    return algs is not None and not _algorithms_has_none(algs)


def _dict_missing_exp(node: ast.Dict) -> bool:
    if any(k is None for k in node.keys):
        return False
    return not any(_str_const(k) == "exp" for k in node.keys)


def _check_token_check(source: Source) -> Iterator[Report]:
    if source.is_test:
        return
    if not any("jwt" in name.lower() for name in source.imports.values()):
        return
    for scope in scopes(source.tree):
        says_unverified = not isinstance(scope, ast.Module) and bool(
            _UNVERIFIED_FN_RE.search(scope.name)
        )
        verified_tokens: set[str] = set()
        dict_vars: dict[str, ast.Dict] = {}
        exp_assigned: set[str] = set()
        for node in own_nodes(scope):
            if isinstance(node, ast.Call) and _is_jwt_verified_decode(
                node, source.imports
            ):
                if node.args and (tok := last_name(node.args[0])):
                    verified_tokens.add(tok)
            for name, value in _assign_targets(node):
                if isinstance(value, ast.Dict):
                    dict_vars[name] = value
                else:
                    dict_vars.pop(name, None)
            if (
                isinstance(node, ast.Assign)
                and len(node.targets) == 1
                and isinstance(node.targets[0], ast.Subscript)
                and isinstance(node.targets[0].value, ast.Name)
                and _str_const(node.targets[0].slice) == "exp"
            ):
                exp_assigned.add(node.targets[0].value.id)

        for node in own_nodes(scope):
            if not isinstance(node, ast.Call):
                continue
            resolved = full_name(node.func, source.imports)
            if _is_jwt_unverified_decode(node, source.imports):
                tok = last_name(node.args[0]) if node.args else None
                if not says_unverified and not (tok and tok in verified_tokens):
                    yield source.at(node, _TOKEN_UNVERIFIED_MSG)
                continue
            if _is_jwt_decode(node, source.imports):
                opts = _kwarg(node, "options")
                algs = _kwarg(node, "algorithms")
                if (
                    _dict_bool_entry(opts, "verify_exp") is False
                    or _dict_bool_entry(opts, "verify_aud") is False
                    or _dict_bool_entry(opts, "verify_iss") is False
                    or algs is None
                    or _algorithms_has_none(algs)
                ):
                    yield source.at(node, _TOKEN_UNVERIFIED_MSG)
                continue
            if resolved in {"jwt.encode", "jose.jwt.encode"} and node.args:
                payload = node.args[0]
                if isinstance(payload, ast.Dict) and _dict_missing_exp(payload):
                    yield source.at(node, _TOKEN_ENDLESS_MSG)
                elif (
                    isinstance(payload, ast.Name)
                    and payload.id in dict_vars
                    and payload.id not in exp_assigned
                    and _dict_missing_exp(dict_vars[payload.id])
                ):
                    yield source.at(node, _TOKEN_ENDLESS_MSG)


TOKEN_CHECK = Rule(
    "token-check",
    "decoding a JWT without verifying it, or signing one with no expiration",
    _check_token_check,
)


# --- Rule 8: fail-open ---

_FAIL_OPEN_MSG = (
    "this security check fails open on an error, letting the caller through when "
    "verification breaks: return False or reject the request"
)
_SECURITY_FN_WORDS = frozenset(
    {
        "access",
        "admin",
        "allow",
        "allowed",
        "allows",
        "auth",
        "authenticate",
        "authenticated",
        "authorize",
        "authorized",
        "permission",
        "permissions",
        "permit",
        "permitted",
        "signature",
        "trusted",
        "validate",
        "verified",
        "verify",
    }
)
_NEGATED_FN_WORDS = frozenset(
    {
        "blocked",
        "denied",
        "deny",
        "disabled",
        "expired",
        "forbidden",
        "invalid",
        "locked",
        "missing",
        "needs",
        "not",
        "refused",
        "rejected",
        "revoked",
        "unauthenticated",
        "unauthorized",
        "untrusted",
    }
)
_SECURITY_CALL_PREFIXES = (
    "verify_",
    "check_",
    "validate_",
    "authorize_",
    "authenticate_",
)


def _is_security_fn(scope: Scope) -> bool:
    if isinstance(scope, ast.Module):
        return False
    parts = words(scope.name)
    if any(part in _NEGATED_FN_WORDS for part in parts):
        return False
    return any(part in _SECURITY_FN_WORDS for part in parts) or (
        parts[0] in {"require", "enforce", "ensure", "check"}
        and any(
            part in {"rate", "limit", "token", "session", "role", "member"}
            for part in parts
        )
    )


def _body_has_security_call(stmts: list[ast.stmt], imported: dict[str, str]) -> bool:
    for stmt in stmts:
        for node in ast.walk(stmt):
            if not isinstance(node, ast.Call):
                continue
            if _is_jwt_decode(node, imported):
                return True
            name = _callee_name(node)
            if name and (
                name.startswith(_SECURITY_CALL_PREFIXES)
                or name in {"verify", "compare_digest", "check_rate_limit"}
            ):
                return True
    return False


def _handler_returns_true(stmts: list[ast.stmt]) -> ast.Return | None:
    for stmt in stmts:
        for node in ast.walk(stmt):
            if (
                isinstance(node, ast.Return)
                and isinstance(node.value, ast.Constant)
                and node.value.value is True
            ):
                return node
    return None


def _handler_leaves(stmts: list[ast.stmt]) -> bool:
    return any(
        isinstance(stmt, ast.Return | ast.Raise | ast.Break | ast.Continue)
        for stmt in stmts
    )


def _check_fail_open_block(
    stmts: list[ast.stmt],
    source: Source,
    in_security_fn: bool,
) -> Iterator[Report]:
    for idx, stmt in enumerate(stmts):
        if isinstance(stmt, ast.Try):
            has_sec_call = _body_has_security_call(stmt.body, source.imports)
            has_after = idx + 1 < len(stmts)
            for handler in stmt.handlers:
                ret_true = _handler_returns_true(handler.body)
                if ret_true is not None and (in_security_fn or has_sec_call):
                    yield source.at(ret_true, _FAIL_OPEN_MSG)
                elif (
                    (in_security_fn or has_sec_call)
                    and has_after
                    and not _handler_leaves(handler.body)
                ):
                    yield source.at(handler.body[0], _FAIL_OPEN_MSG)
            yield from _check_fail_open_block(stmt.body, source, in_security_fn)
            for handler in stmt.handlers:
                yield from _check_fail_open_block(handler.body, source, in_security_fn)
            yield from _check_fail_open_block(stmt.orelse, source, in_security_fn)
            yield from _check_fail_open_block(stmt.finalbody, source, in_security_fn)
        elif isinstance(stmt, ast.If | ast.For | ast.AsyncFor | ast.While):
            yield from _check_fail_open_block(stmt.body, source, in_security_fn)
            yield from _check_fail_open_block(stmt.orelse, source, in_security_fn)
        elif isinstance(stmt, ast.With | ast.AsyncWith):
            yield from _check_fail_open_block(stmt.body, source, in_security_fn)


def _is_negated_fn(scope: Scope) -> bool:
    return not isinstance(scope, ast.Module) and any(
        part in _NEGATED_FN_WORDS for part in words(scope.name)
    )


def _check_fail_open(source: Source) -> Iterator[Report]:
    if source.is_test:
        return
    for scope in scopes(source.tree):
        if _is_negated_fn(scope):
            continue
        yield from _check_fail_open_block(scope.body, source, _is_security_fn(scope))


FAIL_OPEN = Rule(
    "fail-open",
    "an auth, rate-limit or signature check that fails open on an error",
    _check_fail_open,
)


RULES: tuple[Rule, ...] = (
    CHECK_ANSWER,
    CIPHER_NONCE,
    PASSWORD_HASH,
    SAFE_LOGS,
    SECRET_ANSWER,
    SECRET_COMPARE,
    TOKEN_CHECK,
    FAIL_OPEN,
)
