"""The rules about secrets, tokens, cryptography and logs.

Each reads one file without its types, so a rule reports only what the file itself shows: a function that
answers with a bool, a name that holds a secret, or a call of a known library.
"""

import ast
import re
from collections import defaultdict
from collections.abc import Iterable, Iterator, Sequence
from dataclasses import dataclass, field
from pathlib import PurePath

from coding_kit.names import (
    ends_in,
    is_password,
    is_password_hash,
    is_secret,
    signs_in,
    words,
)
from coding_kit.scope import (
    Function,
    Scope,
    every_node,
    full_name,
    last_name,
    own_nodes,
    scopes,
)
from coding_kit.source import Report, Rule, Source

# --- Names ---

_TRAILING_DIGITS = re.compile(r"(?<!\d)_?\d+$")
_LOGIN_CODE = re.compile(
    r"(?:^| )(?:[ht]?otp|passcode|(?:[ht]?otp|one time|recovery|reset|two factor|verification) code)$"
)
_OPEN_PEMS = frozenset({"ca", "cert", "certificate", "chain", "crt", "csr", "public", "root"})  # fmt: skip
# Last words that say which secret is meant, or something about it.
_LABELS = frozenset({"name", "type", "kind", "id"})
_FACTS = frozenset({
    "usage", "count", "limit", "path", "url", "endpoint", "env", "file", "prefix", "hash", "fingerprint", "parameter",
})  # fmt: skip
_HASHED_SECRETS = frozenset({"signature", "hmac", "password", "passwd", "passphrase", "pin", "otp"})  # fmt: skip
_PROOFS = frozenset({"accesskey", "authheader", "hmac", "signature"})
# Words before "token" for one that opens nothing.
_OPENS_NOTHING = frozenset({
    "page", "next", "prev", "previous", "continuation", "cursor", "sync", "resume", "scroll", "cancel", "cancellation",
    "abort", "ast", "lex", "lexer", "syntax", "design", "color", "theme", "css", "prompt", "completion", "idempotency",
    "first", "last", "stop", "max", "per", "cur", "known", "special", "suppress", "wildcard", "open", "close", "pad", "bos", "eos",
})  # fmt: skip
_PASSWORD_WORDS = frozenset({"password", "passwd", "passphrase", "pwd", "pw"})
_PASSWORD_FORMS = frozenset({"bytes", "input", "plain", "raw", "str", "string", "text", "value"})  # fmt: skip
_PROGRAM_PASSWORDS = frozenset({
    "database", "db", "dsn", "mysql", "pg", "postgres", "proxy", "redis", "service", "smtp",
})  # fmt: skip
_DONE = frozenset({"encrypted", "hashed", "masked", "redacted"})
# First words of a function, and of no value: `bulk_edit.remove_password`.
_DOES = frozenset({
    "add", "build", "change", "create", "delete", "disable", "enable", "generate", "get", "make", "parse", "remove", "set",
    "update",
})  # fmt: skip
_CONFIG = frozenset({"config", "configuration", "conf", "constants", "env", "environment", "secrets", "settings"})  # fmt: skip
_ERRORS = frozenset({"error", "errors", "message", "messages", "msg"})


def _strip_number(name: str) -> str:
    return _TRAILING_DIGITS.sub("", name)


def _is_yes_or_no(parts: list[str]) -> bool:
    return parts[0] in {"has", "is"}


def _is_login_code(name: str) -> bool:
    if name[:1].isupper():
        return False
    parts = words(_strip_number(name))
    return not _is_yes_or_no(parts) and bool(_LOGIN_CODE.search(" ".join(parts)))


def _is_key_pem(name: str) -> bool:
    parts = words(name)
    return len(parts) > 1 and parts[-1] == "pem" and _OPEN_PEMS.isdisjoint(parts)


def _is_secret_hash(name: str) -> bool:
    parts = words(_strip_number(name))
    return is_password_hash(name) or (
        not _is_yes_or_no(parts)
        and parts[-1] == "hash"
        and not _HASHED_SECRETS.isdisjoint(parts[:-1])
    )


def _is_logged_secret(name: str) -> bool:
    return (
        is_secret(name)
        or is_password_hash(name)
        or _is_login_code(name)
        or _is_key_pem(name)
    )


def _is_compared_secret(name: str) -> bool:
    base = _strip_number(name)
    parts = words(base)
    if _is_yes_or_no(parts) or (len(parts) > 1 and parts[0] in _DOES):
        return False
    if parts[-1] == "token" and len(parts) > 1 and parts[-2] in _OPENS_NOTHING:
        return False
    if parts[-1] in _PROOFS or "".join(parts[-2:]) in _PROOFS:
        return parts[0] != "verify"
    return is_secret(base) or _is_login_code(base) or _is_secret_hash(base)


def _is_typed_password(name: str) -> bool:
    """Says whether a person typed what has this name: password_input does, db_password is the program's own."""
    parts = words(name)
    if _is_yes_or_no(parts) or not (_DONE | _PROGRAM_PASSWORDS).isdisjoint(parts):
        return False
    while len(parts) > 1 and parts[-1] in _PASSWORD_FORMS:
        parts.pop()
    return (
        parts[-1] in {"pwd", "pw"}
        or parts[-1] in {"pin", "passcode"}
        or is_password("_".join(parts))
    )


# --- Values ---

# They give back the text that they are called on, in another form.
_SAME_TEXT = frozenset({
    "casefold", "copy", "decode", "encode", "expandtabs", "items", "lower", "lstrip", "removeprefix", "removesuffix",
    "rstrip", "strip", "upper", "get_secret_value",
})  # fmt: skip
# They give back what they get.
_COPIES = frozenset({
    "bytearray", "bytes", "deepcopy", "dict", "dumps", "force_bytes", "force_str", "format", "jsonable_encoder", "list",
    "memoryview", "normalize", "pformat", "repr", "smart_str", "str", "to_bytes", "tuple",
})  # fmt: skip


def _text(node: ast.AST | None) -> str | None:
    return (
        node.value
        if isinstance(node, ast.Constant) and isinstance(node.value, str)
        else None
    )


def _called(call: ast.Call) -> str:
    """The last name of what is called: `new` for `hmac.new()`, and an empty one for `makers[0]()`."""
    return (
        call.func.id
        if isinstance(call.func, ast.Name)
        else call.func.attr
        if isinstance(call.func, ast.Attribute)
        else ""
    )


def _owner(call: ast.Call) -> ast.expr | None:
    return call.func.value if isinstance(call.func, ast.Attribute) else None


def _argument(call: ast.Call, position: int | None, *names: str) -> ast.expr | None:
    """An argument by its name or its position. Nothing says what stands after `*args`."""
    for keyword in call.keywords:
        if keyword.arg in names:
            return keyword.value
    if position is None or len(call.args) <= position:
        return None
    before = call.args[: position + 1]
    return (
        None
        if any(isinstance(arg, ast.Starred) for arg in before)
        else before[position]
    )


def _held_name(node: ast.AST, imported: dict[str, str]) -> str | None:
    """The name of what a value holds: `API_KEY` for `os.getenv("API_KEY").strip()`, `token` for `form.get("token")`."""
    match node:
        case ast.Await(value=value):
            return _held_name(value, imported)
        case ast.Call(func=ast.Attribute(value=owner, attr=name)) if name in _SAME_TEXT:
            return _held_name(owner, imported)
        case ast.Call(
            func=ast.Attribute(value=owner, attr="get" | "pop"), args=[key, *_]
        ):
            asked = words(last_name(owner) or "")
            return _text(key) if _ERRORS.isdisjoint(asked) else None
        case ast.Call(args=[first, *_]):
            if full_name(node.func, imported) == "os.getenv":
                return _text(first)
            if _called(node) in _COPIES and _called(node) != "format":
                return _held_name(first, imported)
            return None
        case _:
            return last_name(node)


def _parts(node: ast.AST) -> list[ast.expr]:
    """What a text is put together from: `f"{a}"`, `a + b`, `"%s" % a`, `"{}".format(a)` and `"".join([a])`."""
    match node:
        case ast.JoinedStr(values=values) | ast.TemplateStr(values=values):
            return [
                value.value
                for value in values
                if isinstance(value, ast.FormattedValue | ast.Interpolation)
            ]
        case ast.BinOp(op=ast.Add(), left=left, right=right):
            return [left, right]
        case ast.BinOp(op=ast.Mod(), left=ast.Constant(), right=right):
            return right.elts if isinstance(right, ast.Tuple) else [right]
        case ast.Call(func=ast.Attribute(value=ast.Constant(), attr="format")):
            return [*node.args, *(keyword.value for keyword in node.keywords)]
        case ast.Call(
            func=ast.Attribute(attr="join"), args=[ast.List() | ast.Tuple() as items]
        ):
            return items.elts
        case _:
            return []


def _is_environ(node: ast.AST, imported: dict[str, str]) -> bool:
    """Says whether this is the whole environment, or a copy of it."""
    if isinstance(node, ast.Call):
        if _called(node) in _SAME_TEXT and (owner := _owner(node)) is not None:
            return _is_environ(owner, imported)
        return _called(node) in _COPIES and any(
            _is_environ(arg, imported) for arg in node.args
        )
    return full_name(node, imported) == "os.environ"


def _bindings(node: ast.AST) -> Iterator[tuple[str, ast.expr | None]]:
    """Gives each name that a node binds, and its value where it is one."""
    targets: Sequence[ast.expr] = ()
    value: ast.expr | None = None
    match node:
        case ast.Assign():
            targets, value = node.targets, node.value
        case ast.AnnAssign() | ast.NamedExpr():
            targets, value = [node.target], node.value
            if value is None:
                return
        case ast.AugAssign() | ast.For() | ast.AsyncFor() | ast.comprehension():
            targets = [node.target]
        case ast.withitem(optional_vars=ast.expr() as target):
            targets = [target]
    for target in targets:
        if isinstance(target, ast.Name):
            yield target.id, value
        elif isinstance(target, ast.Tuple | ast.List):
            for part in ast.walk(target):
                if isinstance(part, ast.Name):
                    yield part.id, None


def _values(scope: Scope) -> dict[str, list[ast.expr]]:
    """Gives every value that a scope gives to each of its names."""
    found: dict[str, list[ast.expr]] = defaultdict(list)
    for node in own_nodes(scope):
        for name, value in _bindings(node):
            if value is not None:
                found[name].append(value)
    return found


def _parameters(scope: Scope) -> list[ast.arg]:
    if isinstance(scope, ast.Module):
        return []
    every = scope.args
    return [*every.posonlyargs, *every.args, *every.kwonlyargs]


def _is_from(name: str | None, packages: tuple[str, ...]) -> bool:
    """Says whether a full name starts at one of these packages."""
    return name is not None and name.partition(".")[0] in packages


def _named_as(annotation: ast.expr | None) -> Iterator[str]:
    """Gives the names in a type, also in one that is written as a text: `"AESGCM | None"`."""
    for node in ast.walk(annotation) if annotation is not None else ():
        if name := last_name(node):
            yield name
        elif text := _text(node):
            yield from re.findall(r"\w+", text)


def _typed(tree: ast.Module) -> Iterator[tuple[str, ast.expr]]:
    """Gives each name of a file that has a type, and that type."""
    for node in every_node(tree):
        match node:
            case ast.arg(arg=name, annotation=ast.expr() as kind):
                yield name, kind
            case ast.AnnAssign(
                target=ast.Name(id=name) | ast.Attribute(attr=name), annotation=kind
            ):
                yield name, kind


def _checked_scopes(source: Source) -> tuple[Scope, ...]:
    """Gives the scopes to check: a test makes up its secrets."""
    return () if source.is_test else scopes(source.tree)


# --- check-answer ---

_CHECK_ANSWER = (
    "nobody reads the answer of this check, so the code goes on when it fails: "
    "branch on it, or return its answer"
)
_COMPARES = frozenset({
    "hmac.compare_digest", "secrets.compare_digest", "bcrypt.checkpw", "django.contrib.auth.hashers.check_password",
    "django.utils.crypto.constant_time_compare", "werkzeug.security.check_password_hash",
})  # fmt: skip
_QUESTION = re.compile(
    r"_*(?:is|has|can|may|allow(?:ed|s)?|authorized?|check|valid(?:ate)?|verif(?:y|ied))(?:_|$)"
)
_YES_OR_NO = re.compile(r"_*(?:is|has|can)_")


def _is_bool(node: ast.expr | None, imported: dict[str, str]) -> bool:
    match node:
        case ast.Constant(value=bool()) | ast.Compare() | ast.UnaryOp(op=ast.Not()):
            return True
        case ast.Call():
            return full_name(node.func, imported) in _COMPARES
        case _:
            return False


def _can_say_no(
    function: Function, functions: dict[str, list[Function]], imported: dict[str, str]
) -> bool:
    """Says whether a function answers False. One that raises, and then returns True, has nothing to read."""

    def is_yes(answer: ast.expr | None) -> bool:
        if isinstance(answer, ast.Call) and isinstance(answer.func, ast.Name):
            others = [one for one in functions[answer.func.id] if one is not function]
            return bool(others) and not any(
                _can_say_no(one, defaultdict(list), imported) for one in others
            )
        return isinstance(answer, ast.Constant) and answer.value is True

    answers = [
        node.value for node in own_nodes(function) if isinstance(node, ast.Return)
    ]
    if answers and all(map(is_yes, answers)):
        return False
    if function.returns is not None:
        return (
            last_name(function.returns) == "bool" or _text(function.returns) == "bool"
        )
    return bool(answers) and all(_is_bool(answer, imported) for answer in answers)


def _check_answer(source: Source) -> Iterator[Report]:
    methods: dict[str, list[Function]] = defaultdict(list)
    functions: dict[str, list[Function]] = defaultdict(list)
    every = list(_checked_scopes(source))
    in_class = {
        id(node)
        for owner in every_node(source.tree)
        if isinstance(owner, ast.ClassDef)
        for node in owner.body
    }
    for scope in every:
        if not isinstance(scope, ast.Module):
            (methods if id(scope) in in_class else functions)[scope.name].append(scope)

    def is_check(call: ast.Call) -> bool:
        if full_name(call.func, source.imports) in _COMPARES:
            return True
        name = _called(call)
        owner = _owner(call)
        if not _QUESTION.match(name) or "_and_" in name:
            return False
        if owner is None:
            known = [] if name in source.imports else functions[name]
        else:
            known = methods[name] if last_name(owner) in {"self", "cls"} else []
        # `serializer.is_valid(raise_exception=True)`
        raises = any(
            (keyword.arg or "").startswith(("raise", "throw"))
            for keyword in call.keywords
        )
        if raises:
            return False
        if known:
            return all(
                _can_say_no(function, functions, source.imports) for function in known
            )
        return bool(_YES_OR_NO.match(name)) or (
            owner is not None and name == "check_password"
        )

    for scope in every:
        for node in own_nodes(scope):
            if isinstance(node, ast.Expr):
                call = node.value
                if isinstance(call, ast.Await):
                    call = call.value
                if isinstance(call, ast.Call) and is_check(call):
                    yield source.at(call, _CHECK_ANSWER)


CHECK_ANSWER = Rule(
    "check-answer",
    "a verification or constant-time check whose answer nobody reads",
    _check_answer,
)


# --- cipher-nonce ---

_CIPHER_NONCE = (
    "reusing a fixed, zeroed or repeated nonce breaks authenticated encryption: "
    "generate a fresh random nonce for every message with os.urandom(12)"
)
# Their `encrypt` takes the nonce first. AESSIV takes none, and AESGCMSIV stands a repeated one.
_AEADS = frozenset({"AESGCM", "AESCCM", "AESOCB3", "ChaCha20Poly1305"})
# In PyNaCl, the text is first: `SecretBox(key).encrypt(text, nonce)`.
_BOXES = frozenset({"SecretBox"})
_CIPHER_WORDS = frozenset({
    "aead", "aes", "aesccm", "aesgcm", "chacha", "chacha20", "cipher", "gcm",
})  # fmt: skip
_MODES = frozenset({"GCM", "CTR", "CBC", "CFB", "OFB"})
_CIPHER_PACKAGES = ("cryptography", "Crypto", "Cryptodome")
_CIPHER_MODULES = frozenset({"AES", "ChaCha20", "ChaCha20_Poly1305"})
_FROM_TEXT = frozenset({"b64decode", "fromhex", "unhexlify", "urlsafe_b64decode"})
_SIZES = frozenset({"bytes", "len", "length", "size"})
_LOOPS = (
    ast.For,
    ast.AsyncFor,
    ast.While,
    ast.ListComp,
    ast.SetComp,
    ast.DictComp,
    ast.GeneratorExp,
)


def _is_fixed(node: ast.AST | None, fixed: set[str]) -> bool:
    """Says whether a value is the same bytes each time that the code runs."""
    match node:
        case ast.Constant(value=bytes() | str()):
            return True
        case (
            ast.Name(id=name)
            | ast.Attribute(value=ast.Name(id="self" | "cls"), attr=name)
        ):
            return name in fixed
        case ast.List(elts=items) | ast.Tuple(elts=items):
            return all(isinstance(item, ast.Constant) for item in items)
        # The number of zeros changes nothing.
        case ast.BinOp(op=ast.Mult(), left=left, right=right):
            return _is_fixed(left, fixed) or _is_fixed(right, fixed)
        case ast.BinOp(op=ast.Add(), left=left, right=right):
            return _is_fixed(left, fixed) and _is_fixed(right, fixed)
        case ast.Subscript(value=value, slice=ast.Slice()):
            return _is_fixed(value, fixed)
        case ast.Call(func=ast.Name(id="bytes" | "bytearray"), args=args):
            if not args or isinstance(args[0], ast.Constant):
                return True
            size = words(last_name(args[0]) or "")
            return size[-1] in _SIZES or _is_fixed(args[0], fixed)
        case ast.Call(
            func=ast.Attribute(value=owner, attr="encode" | "ljust" | "rjust")
        ):
            return _is_fixed(owner, fixed)
        case ast.Call(func=ast.Attribute(value=owner, attr="to_bytes")):
            return isinstance(owner, ast.Constant)
        case ast.Call(args=[text, *_]):
            return _called(node) in _FROM_TEXT and _is_fixed(text, fixed)
        case _:
            return False


def _leaves(block: list[ast.stmt]) -> bool:
    return bool(block) and isinstance(
        block[-1], ast.Return | ast.Raise | ast.Break | ast.Continue
    )


def _holds(block: Iterable[ast.AST], wanted: ast.AST) -> bool:
    return any(node is wanted for part in block for node in ast.walk(part))


def _runs_after(scope: Scope, first: ast.AST, second: ast.AST) -> bool:
    """Says whether the second node can run after the first one: the `else` never runs after the `if`."""
    for node in own_nodes(scope):
        arms: list[list[ast.stmt]] = []
        if isinstance(node, ast.If):
            arms = [node.body, node.orelse]
        elif isinstance(node, ast.Match):
            arms = [case.body for case in node.cases]
        for arm in arms:
            if _holds(arm, first) and not _holds(arm, second):
                return not _leaves(arm) and not any(_holds(one, second) for one in arms)
    return True


def _repeats_in_loop(scope: Scope, call: ast.Call, name: str) -> bool:
    """Says whether a loop runs the call again with the nonce, and the cipher, that it began with."""
    used = {name} | {
        node.id for node in ast.walk(call.func) if isinstance(node, ast.Name)
    }
    return any(
        isinstance(loop, _LOOPS)
        and _holds([loop], call)
        and used.isdisjoint(
            bound for node in ast.walk(loop) for bound, _ in _bindings(node)
        )
        for loop in own_nodes(scope)
    )


@dataclass(slots=True)
class _Ciphers:
    """What a file says of its ciphers and of its fixed bytes, by name."""

    imports: dict[str, str]
    aeads: set[str] = field(default_factory=set)
    boxes: set[str] = field(default_factory=set)
    # Set once, when the module or the class is made.
    fixed: set[str] = field(default_factory=set)

    def is_one_of(
        self, node: ast.expr | None, made_by: frozenset[str], known: set[str]
    ) -> bool:
        if isinstance(node, ast.Call):
            return _called(node) in made_by
        return node is not None and last_name(node) in known

    def nonce(self, call: ast.Call) -> ast.expr | None:
        """The nonce that a call encrypts with."""
        name, owner = _called(call), _owner(call)
        if name in {"encrypt", "encrypt_into"} and owner is not None:
            if self.is_one_of(owner, _BOXES, self.boxes):
                return _argument(call, 1, "nonce")
            if self.is_one_of(owner, _AEADS, self.aeads):
                return _argument(call, 0, "nonce")
            # `self._gcm.encrypt(nonce, text, None)`. With one argument, that is the text.
            if _CIPHER_WORDS.isdisjoint(words(last_name(owner) or "")):
                return None
            return _argument(call, 0 if len(call.args) > 1 else None, "nonce", "iv")
        if name == "new" and owner is not None and last_name(owner) in _CIPHER_MODULES:
            return _argument(call, 2, "nonce", "iv", "IV")
        return (
            _argument(call, 0, "nonce", "initialization_vector")
            if name in _MODES and self.is_mode(call)
            else None
        )

    def is_mode(self, call: ast.Call) -> bool:
        """Says whether a call makes a cipher mode: `CTR` is a click-through rate too."""
        name = full_name(call.func, self.imports)
        if name is not None:
            return _is_from(name, _CIPHER_PACKAGES)
        owner = _owner(call)
        return owner is not None and last_name(owner) == "modes"


def _ciphers(source: Source) -> _Ciphers:
    found = _Ciphers(source.imports)
    for name, kind in _typed(source.tree):
        for made_by, known in ((_AEADS, found.aeads), (_BOXES, found.boxes)):
            if not made_by.isdisjoint(_named_as(kind)):
                known.add(name)
    for node in every_node(source.tree):
        if isinstance(node, ast.Assign) and isinstance(node.value, ast.Call):
            made, kinds = (
                _called(node.value),
                ((_AEADS, found.aeads), (_BOXES, found.boxes)),
            )
            for made_by, known in kinds:
                if made in made_by:
                    known.update(
                        name for target in node.targets if (name := last_name(target))
                    )
        if isinstance(node, ast.ClassDef):
            for statement in node.body:
                found.fixed.update(
                    name
                    for name, value in _bindings(statement)
                    if _is_fixed(value, found.fixed)
                )
    # Even a random one is the same for every call of a function.
    found.fixed.update(
        name
        for node in own_nodes(source.tree)
        for name, value in _bindings(node)
        if value is not None
    )
    return found


def _only_opens(scope: Scope) -> bool:
    """Says whether a scope decrypts and never encrypts: the nonce is then the choice of whoever sealed it."""
    done = {_called(node) for node in own_nodes(scope) if isinstance(node, ast.Call)}
    return not done.isdisjoint(
        {"decrypt", "decrypt_and_verify", "decryptor"}
    ) and done.isdisjoint({"encrypt", "encrypt_and_digest", "encryptor"})


def _check_cipher_nonce(source: Source) -> Iterator[Report]:
    if not any(word in source.text for word in ("encrypt", "AES", "ChaCha20", *_MODES)):
        return
    ciphers = _ciphers(source)
    for scope in _checked_scopes(source):
        fixed = set() if isinstance(scope, ast.Module) else set(ciphers.fixed)
        fixed.difference_update(parameter.arg for parameter in _parameters(scope))
        used: dict[tuple[str, str], ast.Call] = {}
        for node in own_nodes(scope):
            for name, value in _bindings(node):
                fixed.discard(name)
                if _is_fixed(value, fixed):
                    fixed.add(name)
                used = {key: call for key, call in used.items() if key[1] != name}
            if isinstance(node, ast.Subscript) and isinstance(node.ctx, ast.Store):
                fixed.discard(last_name(node.value) or "")
            if (
                not isinstance(node, ast.Call)
                or (nonce := ciphers.nonce(node)) is None
                or _only_opens(scope)
            ):
                continue
            if _is_fixed(nonce, fixed):
                yield source.at(node, _CIPHER_NONCE)
            elif isinstance(nonce, ast.Name) and _called(node) == "encrypt":
                # A nonce may serve two messages under two keys.
                key = ast.dump(node.func), nonce.id
                before = used.setdefault(key, node)
                if (
                    before is not node and _runs_after(scope, before, node)
                ) or _repeats_in_loop(scope, node, nonce.id):
                    yield source.at(node, _CIPHER_NONCE)


CIPHER_NONCE = Rule(
    "cipher-nonce",
    "a fixed, zeroed or repeated nonce passed to an AEAD cipher",
    _check_cipher_nonce,
)


# --- password-hash ---

_PASSWORD_HASH = (
    "this hash is made to be fast, so a leaked table lets a GPU try billions of "
    "passwords a second: use Argon2, scrypt, bcrypt or PBKDF2"
)
_FAST = re.compile(
    r"(?:md5|sha1|sha224|sha256|sha384|sha512|sha3_\d+|blake2[bs]|blake3)"
)
_SLOW = ("argon2", "bcrypt", "scrypt", "pbkdf2", "hashpw", "hash_password")
# Their objects hash slowly: `PasswordHasher().hash(password)`.
_SLOW_PACKAGES = ("argon2", "passlib", "pwdlib")
_SLOW_HASHERS = frozenset({"CryptContext", "PasswordHash", "PasswordHasher"})


def _fast_data(call: ast.Call, imported: dict[str, str]) -> list[ast.expr] | None:
    """What a fast hash is made of, or None for any other call."""
    name = full_name(call.func, imported) or ""
    module, _, made = name.rpartition(".")
    if name in {"hmac.new", "hmac.digest"}:
        at = 1
        fast = True
    elif name == "hashlib.new":
        at = 1
        algorithm = _text(_argument(call, 0, "name")) or ""
        fast = bool(_FAST.fullmatch(algorithm.lower().replace("-", "")))
    elif module in {"hashlib", "blake3"}:
        at = 0
        fast = bool(_FAST.fullmatch(made))
    else:
        # `Crypto.Hash.SHA256.new(data)` of PyCryptodome, and `hashes.Hash(...)` of cryptography.
        at = 0
        fast = module.startswith(("Crypto.Hash.", "Cryptodome.Hash.")) or name.endswith(
            "hashes.Hash"
        )
        if name.endswith("hashes.Hash"):
            return []
    if not fast:
        return None
    data = _argument(call, at, "data", "msg", "string")
    return [] if data is None else [data]


def _holds_password(
    node: ast.AST, passwords: set[str], imported: dict[str, str]
) -> bool:
    parts = _parts(node)
    if parts:
        return any(_holds_password(part, passwords, imported) for part in parts)
    if isinstance(node, ast.Call):
        if _called(node) in _SAME_TEXT and (owner := _owner(node)) is not None:
            return _holds_password(owner, passwords, imported)
        if _called(node) in _COPIES:
            return any(_holds_password(arg, passwords, imported) for arg in node.args)
    name = _held_name(node, imported)
    return name is not None and (name in passwords or _is_typed_password(name))


def _made_of(scope: Scope, given: Iterable[ast.expr]) -> set[int]:
    """Gives the ids of all nodes that some values are made of, also through variables."""
    values = _values(scope)
    seen: set[int] = set()
    left = list(given)
    while left:
        for node in ast.walk(left.pop()):
            seen.add(id(node))
            if isinstance(node, ast.Name):
                left.extend(values.pop(node.id, []))
    return seen


def _slow_hashers(source: Source) -> set[str]:
    """Gives the names that hold an object of a library for passwords: `hasher = PasswordHasher()`."""
    found = {
        name
        for name, kind in _typed(source.tree)
        if any(
            one in _SLOW_HASHERS and _is_from(source.imports.get(one), _SLOW_PACKAGES)
            for one in _named_as(kind)
        )
    }
    for node in every_node(source.tree):
        if isinstance(node, ast.Assign) and isinstance(node.value, ast.Call):
            if _is_from(full_name(node.value.func, source.imports), _SLOW_PACKAGES):
                found.update(filter(None, map(last_name, node.targets)))
    return found


def _is_slow(call: ast.Call, hashers: set[str], imported: dict[str, str]) -> bool:
    name = full_name(call.func, imported) or ast.unparse(call.func)
    if any(slow in name.lower() for slow in _SLOW):
        return True
    owner = _owner(call)
    if isinstance(owner, ast.Call):
        return _is_from(full_name(owner.func, imported), _SLOW_PACKAGES)
    return owner is not None and last_name(owner) in hashers


def _right_sums(source: Source, scope: Scope, hashers: set[str]) -> set[int]:
    """Gives what goes into a slow hash, and the sums of two texts that `compare_digest` gets to have one length."""
    right: set[int] = set()
    calls = [node for node in own_nodes(scope) if isinstance(node, ast.Call)]
    sums = {id(call) for call in calls if _fast_data(call, source.imports) is not None}
    for call in calls:
        if _is_slow(call, hashers, source.imports):
            right |= _made_of(scope, [*call.args, *(kw.value for kw in call.keywords)])
        elif _called(call) == "compare_digest" and len(call.args) == 2:
            one, two = (_made_of(scope, [arg]) & sums for arg in call.args)
            if one and two:
                right |= one | two
    return right


def _check_password_hash(source: Source) -> Iterator[Report]:
    # Pwned Passwords is asked with the first characters of a SHA-1.
    is_lookup = "pwned" in source.text.lower()
    slow: set[str] | None = None
    for scope in _checked_scopes(source):
        passwords: set[str] = set()
        sums: dict[str, ast.Call] = {}
        found: list[tuple[ast.Call, ast.Call]] = []
        for node in own_nodes(scope):
            for name, value in _bindings(node):
                passwords.discard(name)
                sums.pop(name, None)
                if value is None:
                    continue
                if _holds_password(value, passwords, source.imports):
                    passwords.add(name)
                if (
                    isinstance(value, ast.Call)
                    and _fast_data(value, source.imports) is not None
                ):
                    sums[name] = value
            if not isinstance(node, ast.Call):
                continue
            data = _fast_data(node, source.imports)
            made = node
            owner = _owner(node)
            if data is None and _called(node) == "update" and owner is not None:
                made = sums.get(last_name(owner) or "", node)
                data = node.args if made is not node else None
            if data and any(
                _holds_password(one, passwords, source.imports) for one in data
            ):
                found.append((node, made))
        if not found:
            continue
        if slow is None:
            slow = _slow_hashers(source)
        right = _right_sums(source, scope, slow)
        for node, made in found:
            is_sha1 = (full_name(made.func, source.imports) or "").endswith("sha1")
            says_so = _argument(made, None, "usedforsecurity") is not None
            if id(made) not in right and not (is_sha1 and (is_lookup or says_so)):
                yield source.at(node, _PASSWORD_HASH)


PASSWORD_HASH = Rule(
    "password-hash",
    "hashing a password with a fast hash instead of Argon2, scrypt, bcrypt or PBKDF2",
    _check_password_hash,
)


# --- safe-logs ---

_SAFE_LOGS = (
    "this log line can write a secret, raw headers, a raw URL or a request body: "
    "leave it out, or log only the safe fields you need"
)
_LEVELS = frozenset({
    "trace", "debug", "info", "success", "warning", "warn", "error", "critical", "exception", "fatal", "log", "msg", "bind",
})  # fmt: skip
# They add a value to each log line that follows.
_BINDS = frozenset({
    "structlog.contextvars.bind_contextvars", "structlog.contextvars.bound_contextvars",
    "structlog.threadlocal.bind_threadlocal", "structlog.threadlocal.bound_threadlocal",
})  # fmt: skip
# A field of a text that `str.format` fills in: `{0.access_token}` or `{api.user.password!r}`.
_FORMAT_FIELD = re.compile(r"\{(\w+)(?:\.\w+)*\.(\w+)[!:}]")
# Their loggers fill in `%s`, or nothing.
_NO_FORMAT = frozenset({"logging", "structlog"})
_MASKS = frozenset({"mask", "masked", "redact", "redacted"})
_HASHES = frozenset({"digest", "hash", "hashed", "sha256"})
_DESCRIBES = _LABELS | {"len", "length", "count"}
_SECRET_HEADERS = frozenset({
    "authorization", "proxy-authorization", "cookie", "set-cookie", "x-api-key", "x-auth-token", "x-csrf-token",
    "x-session-token",
})  # fmt: skip
# `request.data` of Flask, `request.POST` of Django, and `await request.json()` of Starlette.
_BODIES = frozenset({"POST", "body", "data", "form", "json", "text", "values", "get_data", "get_json"})  # fmt: skip
_WHOLE_URLS = frozenset({
    "url", "query", "query_params", "query_string", "full_path", "args", "build_absolute_uri", "get_full_path",
})  # fmt: skip
_CLI_MODULES = frozenset({"argparse", "click", "typer"})
_WEB_MODULES = frozenset({
    "aiohttp", "bottle", "django", "fastapi", "flask", "http", "litestar", "quart", "sanic", "starlette", "tornado",
})  # fmt: skip


def _imports_one_of(source: Source, listed: frozenset[str]) -> bool:
    return not listed.isdisjoint(
        name.partition(".")[0] for name in source.imports.values()
    )


def _is_command(source: Source) -> bool:
    """Says whether whoever runs the file is the only one it talks to. A server may read arguments too."""
    return _imports_one_of(source, _CLI_MODULES) and not _imports_one_of(
        source, _WEB_MODULES
    )


def _is_script(source: Source) -> bool:
    """Says whether what the file prints goes to the person who runs it."""
    return _is_command(source) or (
        not _imports_one_of(source, _WEB_MODULES)
        and any(
            isinstance(node, ast.If)
            and isinstance(node.test, ast.Compare)
            and last_name(node.test.left) == "__name__"
            for node in source.tree.body
        )
    )


def _is_request(node: ast.AST) -> bool:
    return last_name(node) in {"req", "request"}


def _is_headers(node: ast.AST) -> bool:
    """Says whether this is all the headers of a request, or a copy of them."""
    if isinstance(node, ast.Call):
        if _called(node) in _SAME_TEXT | {"raw"} and (owner := _owner(node)):
            return _is_headers(owner)
        return _called(node) in _COPIES and any(map(_is_headers, node.args))
    return (
        isinstance(node, ast.Attribute)
        and node.attr in {"headers", "META"}
        and _is_request(node.value)
    )


def _is_secret_header(node: ast.AST) -> bool:
    """Says whether this is one header of a request that lets someone in, or a cookie."""
    match node:
        case ast.Attribute(value=owner, attr="cookies" | "COOKIES"):
            return _is_request(owner)
        case (
            ast.Call(func=ast.Attribute(value=owner, attr="get"), args=[key, *_])
            | ast.Subscript(value=owner, slice=key)
        ):
            if _is_headers(owner):
                header = _text(key) or ""
                return header.lower() in _SECRET_HEADERS or is_secret(header)
            return isinstance(owner, ast.Attribute) and _is_secret_header(owner)
        case _:
            return False


def _is_raw_request(node: ast.AST) -> bool:
    """Says whether this is the URL of a request with its query, or its whole body."""
    match node:
        case ast.Await(value=value) | ast.Call(func=ast.Attribute() as value, args=[]):
            return _is_raw_request(value)
        case ast.Attribute(value=owner, attr=name):
            return (name in _BODIES | _WHOLE_URLS and _is_request(owner)) or (
                name == "query" and _is_raw_request(owner)
            )
        case _:
            return False


def _hides(node: ast.AST | None, safe: set[str], *, is_hash: bool = False) -> bool:
    """Says whether a value under the name of a secret gives nothing of it away."""
    match node:
        case ast.Constant() | ast.Compare() | ast.UnaryOp(op=ast.Not()):
            return True
        case ast.IfExp(body=one, orelse=two):
            return _hides(one, safe, is_hash=is_hash) and _hides(
                two, safe, is_hash=is_hash
            )
        # The first letters of a token.
        case ast.Subscript(slice=ast.Slice()):
            return True
        case ast.JoinedStr() | ast.TemplateStr():
            return all(_hides(part, safe, is_hash=is_hash) for part in _parts(node))
        case ast.Name(id=name) if name in safe:
            return True
        case ast.Name(id=name) | ast.Attribute(attr=name):
            # `token=token_id`
            parts = words(name)
            return parts[-1] in _DESCRIBES and not (is_hash and parts[-1] == "hash")
        case ast.Call():
            name = _called(node)
            # `hash_map.get("token")` calls `get`.
            hiding = _MASKS if is_hash else _MASKS | _HASHES
            return name in {"bool", "len", "type"} or not hiding.isdisjoint(words(name))
        case _:
            return False


@dataclass(frozen=True, slots=True)
class _Logged:
    """What the names of a scope hold: `leaking` a secret, or `safe` one that hides itself, a `SecretStr`."""

    imports: dict[str, str]
    leaking: set[str]
    safe: set[str]

    def leaks(self, node: ast.AST) -> bool:
        if (
            _is_headers(node)
            or _is_secret_header(node)
            or _is_raw_request(node)
            or _is_environ(node, self.imports)
        ):
            return True
        match node:
            case ast.Name(id=name) if name in self.leaking or name in self.safe:
                return name in self.leaking
            case ast.Await(value=value) | ast.Starred(value=value):
                return self.leaks(value)
            case ast.IfExp(body=one, orelse=two):
                return self.leaks(one) or self.leaks(two)
            case (
                ast.BoolOp(values=values)
                | ast.List(elts=values)
                | ast.Tuple(elts=values)
                | ast.Set(elts=values)
            ):
                return any(map(self.leaks, values))
            case ast.Dict(keys=keys, values=values):
                return any(
                    self.entry_leaks(_text(key), value)
                    for key, value in zip(keys, values, strict=True)
                )
            case ast.Call():
                return self._call_leaks(node)
            case ast.BinOp() | ast.JoinedStr() | ast.TemplateStr():
                return any(map(self.leaks, _parts(node)))
        return not _hides(node, self.safe) and self._is_named_secret(node)

    def _is_named_secret(self, node: ast.AST) -> bool:
        name = _held_name(node, self.imports)
        return name is not None and _is_logged_secret(name)

    def _call_leaks(self, call: ast.Call) -> bool:
        name, owner = _called(call), _owner(call)
        if name == "get_secret_value":
            return True
        if _hides(call, self.safe):
            return False
        if parts := _parts(call):
            return any(map(self.leaks, parts))
        if name in _SAME_TEXT and owner is not None:
            return self.leaks(owner)
        if name in _COPIES:
            return any(map(self.leaks, call.args)) or any(
                self.entry_leaks(keyword.arg, keyword.value)
                for keyword in call.keywords
                if name == "dict"
            )
        return self._is_named_secret(call)

    def entry_leaks(self, key: str | None, value: ast.expr) -> bool:
        """Says whether a value under a key does: `password=anything` does."""
        if key is not None and _is_logged_secret(key):
            if not _hides(value, self.safe, is_hash=is_password_hash(key)):
                return True
        return self.leaks(value)


def _formats_secret(call: ast.Call) -> bool:
    """Says whether the text of a log line reads a secret from what the call gives it: `"{0.access_token}"`."""
    text = _text(call.args[0]) if call.args else None
    given = {
        *map(str, range(len(call.args) - 1)),
        *(one.arg for one in call.keywords),
    }
    return text is not None and any(
        of in given and _is_logged_secret(name)
        for of, name in _FORMAT_FIELD.findall(text)
    )


def _is_logger(node: ast.expr, imported: dict[str, str]) -> bool:
    """`logger`, `self.log`, `logger.bind(...)` and `logging.getLogger(...)`."""
    if isinstance(node, ast.Call):
        if (full_name(node.func, imported) or "").startswith(
            ("logging.", "structlog.")
        ):
            return True
        owner = _owner(node)
        return owner is not None and _is_logger(owner, imported)
    return full_name(node, imported) in {"logging", "structlog"} or not {
        "log",
        "logger",
    }.isdisjoint(words(last_name(node) or ""))


def _is_log_call(source: Source, call: ast.Call, loggers: set[str]) -> bool:
    name = full_name(call.func, source.imports) or ""
    if name in _BINDS:
        return True
    if isinstance(call.func, ast.Name):
        return name.startswith("logging.") and name.removeprefix("logging.") in _LEVELS
    owner = _owner(call)
    level = _called(call)
    return (
        owner is not None
        # `ainfo` of structlog is the `info` that is awaited.
        and (level in _LEVELS or (level[:1] == "a" and level[1:] in _LEVELS))
        and (last_name(owner) in loggers or _is_logger(owner, source.imports))
    )


def _check_safe_logs(source: Source) -> Iterator[Report]:
    is_script = _is_script(source)
    formats = not _imports_one_of(source, _NO_FORMAT)
    loggers = {
        name
        for node in own_nodes(source.tree)
        for name, value in _bindings(node)
        if isinstance(value, ast.Call) and _is_logger(value, source.imports)
    }
    for scope in _checked_scopes(source):
        # `SecretStr` of Pydantic prints stars.
        safe = {
            parameter.arg
            for parameter in _parameters(scope)
            if parameter.annotation is not None
            and re.search(
                r"Secret(?:Str|Bytes)|Redacted", ast.unparse(parameter.annotation)
            )
        }
        logged = _Logged(source.imports, set(), safe)
        for node in own_nodes(scope):
            for name, value in _bindings(node):
                is_leak = value is not None and logged.leaks(value)
                (logged.leaking.add if is_leak else logged.leaking.discard)(name)
                # `for token in text.split()` gives a word.
                if name == "token" and isinstance(node, ast.For | ast.comprehension):
                    logged.safe.add(name)
            if not isinstance(node, ast.Call):
                continue
            is_print = isinstance(node.func, ast.Name) and node.func.id == "print"
            if (
                not is_script if is_print else _is_log_call(source, node, loggers)
            ) and (
                any(map(logged.leaks, node.args))
                or any(logged.entry_leaks(kw.arg, kw.value) for kw in node.keywords)
                or (formats and _formats_secret(node))
            ):
                yield source.at(node, _SAFE_LOGS)


SAFE_LOGS = Rule(
    "safe-logs",
    "logging a secret, raw headers, a raw URL or a request body",
    _check_safe_logs,
)


# --- secret-answer ---

_SECRET_ANSWER = (
    "this HTTP response sends a secret or password hash to the caller: "
    "leave it out, or return only the fields the caller needs"
)
_TEXT_ANSWERS = frozenset({"PlainTextResponse", "HTMLResponse", "HttpResponse", "Response", "make_response"})  # fmt: skip
_JSON_ANSWERS = frozenset({
    "JSONResponse", "JsonResponse", "ORJSONResponse", "UJSONResponse", "json_response", "jsonify",
})  # fmt: skip
_DUMPS = frozenset({"dict", "json", "model_dump", "model_dump_json"})
_ROUTES = frozenset({"get", "post", "put", "patch", "delete", "head", "options", "api_route", "route"})  # fmt: skip
_FOR_THE_PAGE = frozenset({"csrf", "nosurf", "public", "publishable", "xsrf"})
# An endpoint may hand a new token or key to its owner under its name. These go back to nobody: a reset token goes by
# email, and in an answer it lets anyone take over the account.
_NEVER_ANSWERED = frozenset({"authorization", "cookie", "jwtsecret", "privatekey", "resettoken", "totpsecret"})  # fmt: skip


def _is_for_the_page(name: str) -> bool:
    return not _FOR_THE_PAGE.isdisjoint(words(name))


def _is_never_answered(name: str) -> bool:
    return not _is_for_the_page(name) and (
        is_password(name) or _is_secret_hash(name) or ends_in(name, _NEVER_ANSWERED)
    )


def _is_said(value: ast.expr) -> bool:
    """Says whether a value speaks about a secret: `{"password": ["is too short"]}`."""
    if isinstance(value, ast.List | ast.Tuple | ast.Set):
        return all(map(_is_said, value.elts))
    if _hides(value, set(), is_hash=True):
        return True
    return not _ERRORS.isdisjoint(words(last_name(value) or ""))


def _is_model(call: ast.Call) -> bool:
    """Says whether a call makes an object to answer with: `UserOut(name=name)`."""
    name = _called(call)
    return name[:1].isupper() and name not in _TEXT_ANSWERS | _JSON_ANSWERS


@dataclass(frozen=True, slots=True)
class _Answer:
    imports: dict[str, str]
    values: dict[str, list[ast.expr]]
    # The model whose fields FastAPI sends, whatever the route returns.
    shown_as: str | None = None
    leaves_out: bool = False

    def json_leaks(self, node: ast.expr | None) -> bool:
        if node is None:
            return False
        if _is_environ(node, self.imports):
            return True
        match node:
            case ast.Name(id=name):
                given = self.values.get(name, [])
                return self._entries_leak([(None, node)]) or any(
                    isinstance(one, ast.Dict) and self.json_leaks(one) for one in given
                )
            case ast.Attribute() | ast.Subscript():
                return self._entries_leak([(None, node)])
            case ast.Dict(keys=keys, values=values):
                return self._entries_leak(
                    [
                        (_text(key), value)
                        for key, value in zip(keys, values, strict=True)
                    ]
                )
            case ast.List(elts=values) | ast.Tuple(elts=values):
                return any(map(self.json_leaks, values))
            case ast.Call(keywords=keywords, args=args) if _called(node) in _COPIES:
                return any(map(self.json_leaks, args)) or self._entries_leak(
                    [
                        (keyword.arg, keyword.value)
                        for keyword in keywords
                        if _called(node) == "dict"
                    ]
                )
            # `UserOut(...).model_dump()`
            case ast.Call(
                func=ast.Attribute(value=ast.Call() as model, attr=attr), args=[]
            ) if attr in _DUMPS:
                return self.json_leaks(model)
            case ast.Call(keywords=keywords) if _is_model(node):
                is_shown = self.shown_as in {None, _called(node)}
                return (
                    is_shown
                    and not self.leaves_out
                    and self._entries_leak([(kw.arg, kw.value) for kw in keywords])
                )
            case _:
                return False

    def _entries_leak(self, entries: list[tuple[str | None, ast.expr]]) -> bool:
        # A new pair of keys goes to its owner, and `kdf` says that a password locks the key.
        is_owned = any(
            words(key or "")[-2:] in (["public", "key"], ["publickey"])
            or words(key or "")[0] == "kdf"
            for key, _ in entries
        )
        for key, value in entries:
            if isinstance(value, ast.Dict | ast.List) or _is_environ(
                value, self.imports
            ):
                if self.json_leaks(value):
                    return True
                continue
            if _is_said(value) or not _DONE.isdisjoint(words(key or "")):
                continue
            for name in (key, _held_name(value, self.imports)):
                if name is None or not _is_never_answered(name):
                    continue
                if not (is_owned and ends_in(name, frozenset({"privatekey"}))):
                    return True
        return False

    def text_leaks(self, node: ast.expr | None) -> bool:
        if node is None or _hides(node, set()):
            return False
        if parts := _parts(node):
            return any(map(self.text_leaks, parts))
        name = _held_name(node, self.imports)
        return self.json_leaks(node) or (
            name is not None
            and not _is_for_the_page(name)
            and (is_secret(name) or is_password_hash(name))
        )


def _is_route(scope: Scope) -> bool:
    return not isinstance(scope, ast.Module) and any(
        isinstance(decorator, ast.Call) and _called(decorator) in _ROUTES
        for decorator in scope.decorator_list
    )


def _route_answer(source: Source, scope: Scope) -> _Answer:
    """What a route answers with. FastAPI leaves out what is no field of its `response_model`, or of its return type."""
    values = _values(scope)
    if isinstance(scope, ast.Module) or not _is_route(scope):
        return _Answer(source.imports, values)
    options = {
        keyword.arg: keyword.value
        for decorator in scope.decorator_list
        if isinstance(decorator, ast.Call)
        for keyword in decorator.keywords
    }
    shown = options.get("response_model", scope.returns)
    return _Answer(
        source.imports,
        values,
        None if shown is None else _text(shown) or last_name(shown),
        not {"response_model_exclude", "response_model_include"}.isdisjoint(options),
    )


def _check_secret_answer(source: Source) -> Iterator[Report]:
    for scope in _checked_scopes(source):
        answer = _route_answer(source, scope)
        for node in own_nodes(scope):
            if isinstance(node, ast.Return) and _is_route(scope):
                if answer.json_leaks(node.value):
                    yield source.at(node, _SECRET_ANSWER)
            elif isinstance(node, ast.Call):
                name = _called(node)
                sent = _argument(node, 0, "content", "data", "response", "text", "body")
                if (
                    (name in _TEXT_ANSWERS and answer.text_leaks(sent))
                    or (name in _JSON_ANSWERS and answer.json_leaks(sent))
                    or (name == "jsonify" and answer.json_leaks(_as_dict(node)))
                ):
                    yield source.at(node, _SECRET_ANSWER)


def _as_dict(call: ast.Call) -> ast.Dict:
    """Reads `jsonify(id=1)` as `{"id": 1}`."""
    return ast.Dict(
        [ast.Constant(keyword.arg) for keyword in call.keywords],
        [keyword.value for keyword in call.keywords],
    )


SECRET_ANSWER = Rule(
    "secret-answer",
    "sending a password, its hash or a bare secret in an HTTP response",
    _check_secret_answer,
)


# --- secret-compare ---

_SECRET_COMPARE = (
    "compare secrets in constant time with hmac.compare_digest: "
    "== and in stop at the first byte that differs, leaking timing information"
)
_CUTS_TEXT = frozenset({"split", "rsplit", "splitlines", "findall", "tokenize", "parse", "lex"})  # fmt: skip
_SETS = frozenset({"set", "frozenset", "dict", "Mapping", "MutableMapping", "Set", "AbstractSet"})  # fmt: skip
_ENUM = re.compile(
    r"[A-Z]\w*(?:Type|Kind|Level|Status|State|Mode|Action|Enum|Role|Scope)"
)
_QUERIES = frozenset({"filter", "filter_by", "where", "having", "on", "outerjoin", "select"})  # fmt: skip
_VALIDATORS = frozenset({"field_validator", "model_validator", "root_validator", "validates", "validates_schema", "validator"})  # fmt: skip
# What a value was before: `client_secret != existing_client_secret`. A `stored_token` is what a guess is compared with.
_BEFORE = frozenset({"existing", "new", "old", "prev", "previous", "prior"})
_STORED = _BEFORE | {
    "row",
    "record",
    "stored",
    "current",
    "saved",
    "persisted",
    "last",
    "next",
    "cache",
    "cached",
}
_WRITES = frozenset({"create", "insert", "save", "set", "store", "update", "write"})
_PROVIDERS = frozenset({"adyen", "braintree", "intent", "paypal", "stripe"})
_EXPECTED = frozenset({"actual", "computed", "configured", "correct", "expected", "stored", "valid"})  # fmt: skip
_SENT = frozenset({"req", "request", "body", "query", "header", "headers", "params", "form"})  # fmt: skip
_AGAIN = frozenset({"again", "confirm", "confirmation", "confirmed", "repeat", "repeated", "retyped", "verify"})  # fmt: skip
# A file about the tokens of a language.
_LEXES = re.compile(
    r"(?:^|_|\b)(?:pygments\.token|tokenize|tokenizers?|lexers?)(?:\.\w+)?$|(?:Lexer|Tokenizer)$"
)
# A text that is compared with one of these names is a credential, and not the token of a lexer.
_CREDENTIALS = frozenset({"password", "passwd", "secret", "key", "authorization", "header", "bearer", "apikey"})  # fmt: skip
_PLACEHOLDER = re.compile(
    r"[\W_]*|.*(?:change.?me|default|dummy|example|harness|placeholder|replace|your|xxx).*",
    re.IGNORECASE,
)
_KEY_SHAPED = re.compile(r"(?=.*\d)(?=.*[a-zA-Z])[\w.+/=-]{8,}")
_CALLER_ATTRS = frozenset({
    "cookies", "headers", "GET", "POST", "query_params", "form", "args", "values", "params", "META",
})  # fmt: skip
_UNSIGN_METHODS = frozenset({"unsign", "unsign_object", "decrypt", "decrypt_at_time"})
_SIGNER_OWNERS = frozenset({"signer", "fernet", "itsdangerous"})
_SERIALIZER_OWNERS = frozenset({"signer", "serializer", "itsdangerous"})
_PLAIN_PARSERS = frozenset({"json", "yaml", "toml", "pickle", "marshal", "msgpack"})
_SIGNING_MODULES = ("itsdangerous", "django.core.signing", "cryptography.fernet")


def _is_caller_request_value(node: ast.AST) -> bool:
    """Says whether a value was read directly from the incoming request (cookies, headers, form, query)."""
    match node:
        case ast.Await(value=inner):
            return _is_caller_request_value(inner)
        case ast.Subscript(value=owner):
            return _is_caller_request_value(owner)
        case ast.Attribute(value=owner, attr=attr):
            return (_is_request(owner) and attr in _CALLER_ATTRS) or (
                _is_caller_request_value(owner)
            )
        case ast.Call(func=ast.Attribute(value=owner, attr=name)):
            if name in _SAME_TEXT | {"get", "pop"}:
                return _is_caller_request_value(owner)
            return False
        case ast.Call(args=[first, *_]):
            return _called(node) in _COPIES and _is_caller_request_value(first)
        case _:
            return False


def _is_cookie_of_nobody(node: ast.AST) -> bool:
    """Says whether this reads a cookie whose name says that it lets nobody in: `request.cookies.get("theme")`."""
    match node:
        case (
            ast.Call(
                func=ast.Attribute(value=ast.Attribute(attr=held), attr="get"),
                args=[key, *_],
            )
            | ast.Subscript(value=ast.Attribute(attr=held), slice=key)
        ) if held.lower() == "cookies":
            name = _text(key)
            return name is not None and not (signs_in(name) or is_secret(name))
        case _:
            return False


def _lets_in(node: ast.AST) -> bool:
    return _is_secret_header(node) and not _is_cookie_of_nobody(node)


def _is_intent(node: ast.AST) -> bool:
    """Says whether this is the `client_secret` of a payment, as the provider or our database holds it."""
    parts = words(last_name(node) or "")
    return (
        parts[-2:] == ["client", "secret"]
        and (isinstance(node, ast.Attribute) or len(parts) > 2)
        and not _has(node, _SENT | _EXPECTED | {"given", "input", "data", "payload"})
    )


def _verifies_token(call: ast.Call, imported: dict[str, str]) -> bool:
    """Says whether a call checks the signature of a token, and raises on a bad one."""
    full = full_name(call.func, imported) or ""
    if full in _DECODES:
        if _is_off(_argument(call, None, "verify")):
            return False
        opts = _entries(_argument(call, None, "options"))
        if opts is not None and (
            _is_off(opts.get("verify_signature")) or _is_off(opts.get("verify"))
        ):
            return False
        algs = _argument(call, 2, "algorithms")
        if isinstance(algs, ast.List | ast.Tuple) and any(
            (_text(item) or "").lower() == "none" for item in algs.elts
        ):
            return False
        return True
    if full == "django.core.signing.loads":
        return True
    owner = _owner(call)
    if owner is None:
        return False
    owner_words = set(words(last_name(owner) or ""))
    if not _PLAIN_PARSERS.isdisjoint(owner_words):
        return False
    method = _called(call)
    if method in _UNSIGN_METHODS and not _SIGNER_OWNERS.isdisjoint(owner_words):
        return True
    # `token_service.loads(token)`, where the application wraps its signer.
    if method == "loads" and {"token", "service"} <= owner_words:
        return True
    has_signing_import = any(
        mod == prefix or mod.startswith(f"{prefix}.")
        for mod in imported.values()
        for prefix in _SIGNING_MODULES
    )
    return (
        method == "loads"
        and has_signing_import
        and not _SERIALIZER_OWNERS.isdisjoint(owner_words)
    )


def _verified_token_arg(call: ast.Call, imported: dict[str, str]) -> str | None:
    """The name of the token that a call verifies."""
    first = _argument(call, 0, "jwt", "token", "s", "value")
    is_verified = isinstance(first, ast.Name) and _verifies_token(call, imported)
    return first.id if isinstance(first, ast.Name) and is_verified else None


def _always_exits(stmts: list[ast.stmt]) -> bool:
    """Says whether a statement block always terminates via return/raise/break/continue."""
    for stmt in stmts:
        if isinstance(stmt, ast.Return | ast.Raise | ast.Break | ast.Continue):
            return True
        if (
            isinstance(stmt, ast.If)
            and stmt.orelse
            and _always_exits(stmt.body)
            and _always_exits(stmt.orelse)
        ):
            return True
    return False


def _has(node: ast.AST, listed: frozenset[str]) -> bool:
    """Says whether one of the words is in a name, or in the names that lead to it: `a`, `b` and `c` of `a.b.c`."""
    while isinstance(node, ast.Attribute | ast.Subscript | ast.Call):
        if not listed.isdisjoint(words(last_name(node) or "")):
            return True
        node = node.func if isinstance(node, ast.Call) else node.value
    return not listed.isdisjoint(words(last_name(node) or ""))


def _is_two_of_ours(left: ast.AST, right: ast.AST) -> bool:
    """Says whether nobody guesses: a form asked for a password twice, or both values are stored."""
    one, two = last_name(left), last_name(right)
    if one is None or two is None:
        return False
    if _is_intent(left) and _is_intent(right):
        if _has(left, _PROVIDERS) or _has(right, _PROVIDERS):
            return True
    first, second = words(_strip_number(one)), words(_strip_number(two))
    has_password = not _PASSWORD_WORDS.isdisjoint(first + second)
    if has_password and (
        (one != two and first == second) or not _AGAIN.isdisjoint(first + second)
    ):
        return True
    if isinstance(left, ast.Attribute) and isinstance(right, ast.Attribute):
        if ast.dump(left.value) == ast.dump(right.value):
            return last_name(left.value) not in {
                "self",
                "cls",
            } and _EXPECTED.isdisjoint(first + second)
        owners = left.value, right.value
        if (
            one == two
            and not has_password
            and not any(_has(owner, _SENT) for owner in owners)
        ):
            return all(_has(owner, _STORED) for owner in owners)
    long, short = (first, second) if len(first) > len(second) else (second, first)
    return not has_password and long[0] in _BEFORE and long[1:] == short


@dataclass(slots=True)
class _Compared:
    """What the names of a scope hold: `secret` for one item of a list of them, and `plain` for a word of a text."""

    imports: dict[str, str]
    numbers: frozenset[str]
    lexes: bool
    macs: set[str] = field(default_factory=set)
    lists: set[str] = field(default_factory=set)
    secrets: set[str] = field(default_factory=set)
    plain: set[str] = field(default_factory=set)
    caller: set[str] = field(default_factory=set)
    verified: set[str] = field(default_factory=set)
    # What was in a token whose signature was checked, and one value of it.
    claims: set[str] = field(default_factory=set)
    claimed: set[str] = field(default_factory=set)

    def bind(self, name: str, value: ast.expr | None) -> None:
        for names in (
            self.macs,
            self.lists,
            self.secrets,
            self.plain,
            self.caller,
            self.verified,
            self.claims,
            self.claimed,
        ):
            names.discard(name)
        if value is None:
            return
        if self.is_caller_value(value):
            self.caller.add(name)
        if self.is_claim(value):
            self.claimed.add(name)
        if self.is_mac(value):
            self.macs.add(name)
        elif self.is_list(value):
            self.lists.add(name)
        elif _is_mapping(value) or (
            isinstance(value, ast.Call) and _called(value) in _CUTS_TEXT
        ):
            self.plain.add(name)

    def is_caller_value(self, node: ast.AST) -> bool:
        match node:
            case ast.Name(id=name):
                return name in self.caller
            case ast.Call(func=ast.Attribute(value=owner, attr=name)) if (
                name in _SAME_TEXT
            ):
                return self.is_caller_value(owner)
            case ast.Call(args=[first, *_]) if _called(node) in _COPIES:
                return self.is_caller_value(first)
            case _:
                return _is_caller_request_value(node)

    def is_verified_token(self, node: ast.AST) -> bool:
        match node:
            case ast.Name(id=name):
                return name in self.verified
            case ast.Call(func=ast.Attribute(value=owner, attr=name)) if (
                name in _SAME_TEXT
            ):
                return self.is_verified_token(owner)
            case _:
                return False

    def is_claim(self, node: ast.AST) -> bool:
        """Says whether this was read from a token whose signature was checked: `claims["jti"]`."""
        match node:
            case ast.Name(id=name):
                return name in self.claimed
            case (
                ast.Subscript(value=ast.Name(id=name))
                | ast.Call(func=ast.Attribute(value=ast.Name(id=name), attr="get"))
            ):
                return name in self.claims
            case ast.Call(func=ast.Attribute(value=owner, attr=name)) if (
                name in _SAME_TEXT
            ):
                return self.is_claim(owner)
            case _:
                return False

    def bind_item(self, target: ast.expr, items: ast.expr) -> None:
        """`for key in api_keys` gives a secret, and `for token in text.split()` a word."""
        if isinstance(target, ast.Name):
            if self.is_list(items):
                self.secrets.add(target.id)
            elif last_name(items) in self.plain or (
                isinstance(items, ast.Call) and _called(items) in _CUTS_TEXT
            ):
                self.plain.add(target.id)

    def is_mac(self, node: ast.AST) -> bool:
        match node:
            case ast.Name(id=name):
                return name in self.macs
            case ast.Call(func=ast.Attribute(value=owner, attr="digest" | "hexdigest")):
                return full_name(
                    node.func, self.imports
                ) == "hmac.digest" or self.is_mac(owner)
            case ast.Call():
                if full_name(node.func, self.imports) == "hmac.new":
                    return True
                name, owner = _called(node), _owner(node)
                return (
                    name in _SAME_TEXT and owner is not None and self.is_mac(owner)
                ) or (name.endswith("b64encode") and any(map(self.is_mac, node.args)))
            case _:
                return any(map(self.is_mac, _parts(node)))

    def is_list(self, node: ast.AST) -> bool:
        """Says whether this is a list of secrets, also one cut from a text: `API_KEYS.split(",")`."""
        match node:
            case ast.ListComp(generators=[ast.comprehension(iter=items), *_]):
                return self.is_list(items)
            case ast.Call(func=ast.Attribute(value=owner, attr="split" | "splitlines")):
                name = _held_name(owner, self.imports)
            case ast.Call() if _called(node) in {"list", "tuple", "sorted"}:
                return any(map(self.is_list, node.args))
            case _:
                name = last_name(node)
                if name in self.lists:
                    return True
        if name is None or name in self.plain or words(name)[-1] == "cookies":
            return False
        is_plural = name[-1:] in {"s", "S"}
        return is_plural and _is_compared_secret(name[:-1])

    def is_secret(self, node: ast.AST) -> bool:
        if self.is_mac(node) or _lets_in(node):
            return True
        if parts := _parts(node):
            return any(map(self.is_secret, parts))
        if isinstance(node, ast.Subscript) and not isinstance(node.slice, ast.Slice):
            if self.is_list(node.value):
                return True
        name = _held_name(node, self.imports)
        if name is None or name in self.plain:
            return False
        parts = words(name)
        # The signature of a function, and the token of a lexer.
        if parts[-1] == "signature" and "inspect" in self.imports.values():
            return False
        if parts == ["token"] and self.lexes:
            return False
        return name in self.secrets or _is_compared_secret(name)

    def is_harmless(self, node: ast.AST, other: ast.AST) -> bool:
        """Says whether a comparison with this gives nothing away."""
        match node:
            case ast.Constant(value=str(text)):
                name = _held_name(other, self.imports) or ""
                is_credential = not _CREDENTIALS.isdisjoint(words(name))
                is_header = text.lower() in _SECRET_HEADERS | {"proxy-authenticate"}
                return (
                    is_header
                    or bool(_PLACEHOLDER.fullmatch(text))
                    or not (
                        is_credential or _KEY_SHAPED.fullmatch(text) or _lets_in(other)
                    )
                )
            # The first bytes of a file.
            case ast.Constant(value=value):
                return not isinstance(value, bytes) or len(value) <= 4
            case ast.BinOp(right=ast.Constant(value=int())):
                return True
            case ast.Attribute(value=owner):
                kind = last_name(owner) or ""
                # `Auth.TOKEN` is a member and `Checkout.token` a column, but `Config.API_KEY` is a value.
                if _ENUM.fullmatch(kind) or (
                    kind[:1].isupper()
                    and not kind.isupper()
                    and _CONFIG.isdisjoint(words(kind))
                ):
                    return True
        name = _held_name(node, self.imports) or ""
        parts = words(name)
        # `RECORD_SIG_EOCD64` marks a part of a file.
        is_mark = name.isupper() and not {"magic", "sig", "signature"}.isdisjoint(parts)
        # `token == END_ELEMENT` asks which kind of token this is.
        is_kind = (
            name.isupper()
            and words(_held_name(other, self.imports) or "")[-1:] == ["token"]
            and not self.is_secret(node)
            and _EXPECTED.isdisjoint(parts)
        )
        return (
            name in self.numbers
            or is_mark
            or is_kind
            or (parts[-1] in _LABELS and len(parts) > 1)
        )

    def leaks(self, left: ast.AST, right: ast.AST) -> bool:
        if self.is_caller_value(left) and self.is_caller_value(right):
            return False
        if self.is_verified_token(left) or self.is_verified_token(right):
            return False
        for claim, other in ((left, right), (right, left)):
            if self.is_claim(claim) and not self.is_caller_value(other):
                return False
        return (
            (self.is_secret(left) or self.is_secret(right))
            and not self.is_harmless(left, right)
            and not self.is_harmless(right, left)
            and not _is_two_of_ours(left, right)
        )

    def is_found_in(self, sought: ast.AST, among: ast.AST) -> bool:
        if isinstance(among, ast.List | ast.Tuple):
            return any(self.leaks(sought, item) for item in among.elts)
        parts = words(_held_name(sought, self.imports) or "")
        return (
            not isinstance(sought, ast.Constant)
            and parts[-1] not in _LABELS
            and self.is_list(among)
        )


def _is_replaced(node: ast.If, compare: ast.Compare) -> bool:
    """Says whether `if a != b: a = b` only keeps up with a change."""
    sides = {ast.unparse(compare.left), ast.unparse(compare.comparators[0])}
    return any(
        isinstance(one, ast.Assign)
        and len(one.targets) == 1
        and {ast.unparse(one.targets[0]), ast.unparse(one.value)} == sides
        for one in node.body
    )


def _is_read_back(compare: ast.Compare, values: dict[str, list[ast.expr]]) -> bool:
    """Says whether `saved = save(token)` and then `saved.token != token` only looks at what was written."""
    sides = compare.left, compare.comparators[0]
    for saved, given in (sides, sides[::-1]):
        if isinstance(saved, ast.Attribute) and isinstance(given, ast.Name):
            made = values.get(last_name(saved.value) or "", [])
            if len(made) == 1 and isinstance(call := made[0], ast.Call):
                writes = not _WRITES.isdisjoint(words(_called(call)))
                if writes and given.id in map(last_name, call.args):
                    return True
    return False


def _asks_nobody(scope: Scope) -> set[int]:
    """Gives the ids of the comparisons that a database runs, or that see whether a value changed."""
    found: set[int] = set()
    values = _values(scope)
    for node in own_nodes(scope):
        if isinstance(node, ast.Call) and _called(node) in _QUERIES:
            found.update(
                id(inner)
                for arg in node.args
                if not isinstance(arg, ast.Lambda | ast.GeneratorExp | ast.ListComp)
                for inner in ast.walk(arg)
            )
        elif isinstance(node, ast.If) and isinstance(node.test, ast.Compare):
            if _is_replaced(node, node.test):
                found.add(id(node.test))
        elif isinstance(node, ast.Compare) and _is_read_back(node, values):
            found.add(id(node))
    return found


def _compares_itself(scope: Scope) -> bool:
    """Says whether a function is `__eq__`, or a validator that looks at what one person sent."""
    return not isinstance(scope, ast.Module) and (
        scope.name in {"__eq__", "__ne__"}
        or any(
            isinstance(decorator, ast.Call) and _called(decorator) in _VALIDATORS
            for decorator in scope.decorator_list
        )
    )


def _reads_a_language(source: Source) -> bool:
    """Says whether the tokens of a file are the words of a language: it is a lexer, or uses one."""
    names = [PurePath(source.path).stem, *source.imports.values()]
    names += [node.name for node in source.tree.body if isinstance(node, ast.ClassDef)]
    return any(map(_LEXES.search, names))


def _is_mapping(value: ast.expr | None) -> bool:
    """Says whether this is a dict or a set, or the type of one: they look up a hash, and not the text."""
    if isinstance(value, ast.Subscript):
        value = value.value
    if isinstance(value, ast.Call):
        value = value.func
    return isinstance(value, ast.Set | ast.Dict | ast.DictComp | ast.SetComp) or (
        value is not None and last_name(value) in _SETS
    )


def _mappings(tree: ast.Module) -> Iterator[str]:
    """Gives the names of the dicts and sets that objects hold: `self.passwords = {}`."""
    for node in every_node(tree):
        match node:
            case ast.Assign(targets=[ast.Attribute(attr=name)], value=value) if (
                _is_mapping(value)
            ):
                yield name
            case ast.AnnAssign(
                target=ast.Attribute(attr=name) | ast.Name(id=name), annotation=kind
            ) if _is_mapping(kind):
                yield name


def _walk_expr_nodes(root: ast.AST) -> Iterator[ast.AST]:
    """Yields nodes inside an expression in evaluation order iteratively, stopping at nested scopes."""
    stack: list[ast.AST] = [root]
    while stack:
        node = stack.pop()
        yield node
        match node:
            case (
                ast.GeneratorExp(elt=elt, generators=gens)
                | ast.ListComp(elt=elt, generators=gens)
                | ast.SetComp(elt=elt, generators=gens)
            ):
                stack.append(elt)
                stack.extend(reversed(gens))
            case ast.DictComp(key=key, value=value, generators=gens):
                if value is not None:
                    stack.append(value)
                stack.append(key)
                stack.extend(reversed(gens))
            case _:
                children = [
                    child
                    for child in ast.iter_child_nodes(node)
                    if not isinstance(
                        child, ast.FunctionDef | ast.AsyncFunctionDef | ast.ClassDef
                    )
                ]
                stack.extend(reversed(children))


def _check_expr(
    expr: ast.AST | None,
    held: _Compared,
    ours: set[int],
    source: Source,
    *,
    record_verified: bool,
) -> Iterator[Report]:
    if expr is None:
        return
    for node in _walk_expr_nodes(expr):
        for name, value in _bindings(node):
            held.bind(name, value)
        match node:
            case ast.Call() if record_verified:
                if (tok := _verified_token_arg(node, source.imports)) is not None:
                    held.verified.add(tok)
            case ast.comprehension():
                held.bind_item(node.target, node.iter)
            case ast.Compare() if id(node) not in ours:
                sides = [node.left, *node.comparators]
                if any(
                    held.leaks(left, right)
                    if isinstance(op, ast.Eq | ast.NotEq)
                    else isinstance(op, ast.In | ast.NotIn)
                    and held.is_found_in(left, right)
                    for left, op, right in zip(sides, node.ops, sides[1:], strict=False)
                ):
                    yield source.at(node, _SECRET_COMPARE)


def _claims(stmt: ast.stmt) -> Iterator[str]:
    """Gives the name that gets what is in a token: `data`, also in `data, signed_at = signer.loads(token)`."""
    match stmt:
        case (
            ast.Assign(
                targets=[ast.Name(id=name) | ast.Tuple(elts=[ast.Name(id=name), *_])]
            )
            | ast.AnnAssign(target=ast.Name(id=name))
        ):
            yield name


def _check_stmts(
    stmts: list[ast.stmt],
    held: _Compared,
    ours: set[int],
    source: Source,
) -> Iterator[Report]:
    for stmt in stmts:
        if isinstance(stmt, ast.FunctionDef | ast.AsyncFunctionDef | ast.ClassDef):
            continue
        match stmt:
            case ast.If(test=test, body=body, orelse=orelse):
                yield from _check_expr(test, held, ours, source, record_verified=False)
                before = set(held.verified)
                yield from _check_stmts(body, held, ours, source)
                held.verified = set(before)
                yield from _check_stmts(orelse, held, ours, source)
                held.verified = before
            case (
                ast.Try(
                    body=body, handlers=handlers, orelse=orelse, finalbody=finalbody
                )
                | ast.TryStar(
                    body=body, handlers=handlers, orelse=orelse, finalbody=finalbody
                )
            ):
                before = set(held.verified)
                yield from _check_stmts(body, held, ours, source)
                after_try = set(held.verified)
                all_handlers_exit = bool(handlers) and all(
                    _always_exits(h.body) for h in handlers
                )
                for handler in handlers:
                    held.verified = set(before)
                    yield from _check_stmts(handler.body, held, ours, source)
                held.verified = set(after_try)
                yield from _check_stmts(orelse, held, ours, source)
                after_else = set(held.verified)
                held.verified = after_else if all_handlers_exit else before
                yield from _check_stmts(finalbody, held, ours, source)
            case (
                ast.For(target=target, iter=items, body=body, orelse=orelse)
                | ast.AsyncFor(target=target, iter=items, body=body, orelse=orelse)
            ):
                yield from _check_expr(items, held, ours, source, record_verified=False)
                held.bind_item(target, items)
                before = set(held.verified)
                yield from _check_stmts(body, held, ours, source)
                held.verified = set(before)
                yield from _check_stmts(orelse, held, ours, source)
                held.verified = before
            case ast.While(test=test, body=body, orelse=orelse):
                yield from _check_expr(test, held, ours, source, record_verified=False)
                before = set(held.verified)
                yield from _check_stmts(body, held, ours, source)
                held.verified = set(before)
                yield from _check_stmts(orelse, held, ours, source)
                held.verified = before
            case (
                ast.With(items=items, body=body) | ast.AsyncWith(items=items, body=body)
            ):
                suppressing = _suppresses(stmt, source.imports)
                before = set(held.verified) if suppressing else None
                for item in items:
                    yield from _check_expr(
                        item.context_expr,
                        held,
                        ours,
                        source,
                        record_verified=not suppressing,
                    )
                    if item.optional_vars is not None:
                        for name, value in _bindings(
                            ast.Assign([item.optional_vars], item.context_expr)
                        ):
                            held.bind(name, value)
                yield from _check_stmts(body, held, ours, source)
                if before is not None:
                    held.verified = before
            case ast.Match(subject=subject, cases=cases):
                yield from _check_expr(
                    subject, held, ours, source, record_verified=False
                )
                is_sec = held.is_secret(subject)
                before = set(held.verified)
                for case in cases:
                    held.verified = set(before)
                    if (
                        is_sec
                        and isinstance(case.pattern, ast.MatchAs)
                        and case.pattern.name
                    ):
                        held.secrets.add(case.pattern.name)
                    yield from _check_expr(
                        case.guard, held, ours, source, record_verified=False
                    )
                    yield from _check_stmts(case.body, held, ours, source)
                held.verified = before
            case _:
                # Straight-line statement: bindings and unconditional signature checks take effect.
                for name, value in _bindings(stmt):
                    held.bind(name, value)
                # Note: boolean short-circuiting (`a and verify(tok)`) is conditional, so only
                # top-level calls (e.g. `verify(tok)` or `data = verify(tok)`) count as unconditional.
                top_value: ast.expr | None = None
                if isinstance(stmt, ast.Expr):
                    top_value = stmt.value
                elif isinstance(stmt, ast.Assign | ast.AnnAssign):
                    top_value = stmt.value
                if isinstance(top_value, ast.Await):
                    top_value = top_value.value
                if (
                    isinstance(top_value, ast.Call)
                    and (tok := _verified_token_arg(top_value, source.imports))
                    is not None
                ):
                    held.verified.add(tok)
                if isinstance(top_value, ast.Call) and _verifies_token(
                    top_value, source.imports
                ):
                    held.claims.update(_claims(stmt))
                for child in ast.iter_child_nodes(stmt):
                    yield from _check_expr(
                        child, held, ours, source, record_verified=False
                    )


def _check_secret_compare(source: Source) -> Iterator[Report]:
    numbers = frozenset(
        name
        for node in own_nodes(source.tree)
        for name, value in _bindings(node)
        if isinstance(value, ast.Constant) and isinstance(value.value, int)
    )
    if _is_command(source):
        return
    top = _Compared(source.imports, numbers, _reads_a_language(source))
    top.plain.update(_mappings(source.tree))
    for scope in _checked_scopes(source):
        if _compares_itself(scope):
            continue
        held = top
        if not isinstance(scope, ast.Module):
            held = _Compared(
                source.imports,
                numbers,
                top.lexes,
                set(top.macs),
                set(top.lists),
                set(),
                set(top.plain),
            )
        for parameter in _parameters(scope):
            held.bind(parameter.arg, None)
            if _is_mapping(parameter.annotation):
                held.plain.add(parameter.arg)
        ours = _asks_nobody(scope)
        yield from _check_stmts(scope.body, held, ours, source)


def _in_order(scope: Scope) -> Iterator[ast.AST]:
    """Gives the nodes of a scope, and the `for` of a comprehension before what it makes."""
    for node in own_nodes(scope):
        if isinstance(
            node, ast.ListComp | ast.SetComp | ast.GeneratorExp | ast.DictComp
        ):
            yield from node.generators
        if not isinstance(node, ast.comprehension):
            yield node


SECRET_COMPARE = Rule(
    "secret-compare",
    "comparing a secret with ==, != or in instead of hmac.compare_digest",
    _check_secret_compare,
)


# --- token-check ---

_TOKEN_UNVERIFIED = (
    "this reads a JWT without checking its signature or expiration, so anyone can "
    "forge one: verify it with the issuer's key and an explicit algorithms list"
)
_TOKEN_ENDLESS = (
    "this JWT has no expiration claim (exp), so a stolen token works forever: "
    "add an exp timestamp to the payload"
)
# PyJWT and python-jose have the same `decode(token, key, algorithms, options)`.
_DECODES = frozenset({"jwt.decode", "jwt.decode_complete", "jose.jwt.decode"})
_READS = frozenset({"jose.jwt.get_unverified_claims"})
# They check the signature and leave the claims to `claims.validate()`.
_HALF_DECODES = frozenset({"authlib.jose.jwt.decode", "joserfc.jwt.decode"})
# Where each takes the claims.
_ENCODES = {
    "jwt.encode": 0,
    "jose.jwt.encode": 0,
    "authlib.jose.jwt.encode": 1,
    "joserfc.jwt.encode": 1,
}
_SAYS_SO = re.compile(r"insecure|unsafe|unverified|without_verif", re.IGNORECASE)
_VERIFIES = re.compile(r"_*(?:verify|verified|validate)")


def _says_so(name: str | None) -> bool:
    return name is not None and _SAYS_SO.search(name) is not None


def _entries(node: ast.expr | None) -> dict[str | None, ast.expr] | None:
    """The entries of a dict that is written out. The key of `**more` is None."""
    if isinstance(node, ast.Dict):
        return {
            _text(key): value for key, value in zip(node.keys, node.values, strict=True)
        }
    if isinstance(node, ast.Call) and _called(node) == "dict" and not node.args:
        return {keyword.arg: keyword.value for keyword in node.keywords}
    return None


def _is_off(node: ast.expr | None) -> bool:
    return isinstance(node, ast.Constant) and node.value is False


def _allowed(test: ast.expr, answer: bool) -> set[str]:
    """Gives the names that are one of ours when the test says so. One that isn't "none" can be anything else."""
    match test:
        case ast.UnaryOp(op=ast.Not(), operand=inner):
            return _allowed(inner, not answer)
        case ast.BoolOp(op=op, values=parts) if isinstance(op, ast.And) is answer:
            return set().union(*(_allowed(part, answer) for part in parts))
        case ast.Compare(left=ast.Name(id=name), ops=[op], comparators=[ours]):
            is_same = ast.In | ast.Eq if answer else ast.NotIn | ast.NotEq
            is_none = (_text(ours) or "").lower() == "none"
            return {name} if isinstance(op, is_same) and not is_none else set()
        case _:
            return set()


@dataclass(frozen=True, slots=True)
class _Tokens:
    """What one scope does with its tokens."""

    imports: dict[str, str]
    values: dict[str, list[ast.expr]]
    # The names of tokens that this scope, or another method of its class, verifies.
    verified: set[str]
    # What the module gives to the names that this scope only reads.
    settings: dict[str, list[ast.expr]]
    # The conditions of the scope: `if alg not in ALLOWED: raise`.
    guards: list[ast.If]

    def one(self, node: ast.expr | None) -> ast.expr | None:
        """The value of a name that gets one, or the node itself."""
        if isinstance(node, ast.Name) and len(self.values.get(node.id, [])) == 1:
            return self.values[node.id][0]
        return node

    def setting(self, node: ast.expr | None) -> ast.expr | None:
        """The value of an option, which the module may hold: `algorithms=ALGORITHMS`."""
        if isinstance(node, ast.Name) and len(self.settings.get(node.id, [])) == 1:
            return self.settings[node.id][0]
        return self.one(node)

    def is_header(self, node: ast.expr) -> bool:
        """Says whether this is the header of a token that nobody checked yet."""
        given = self.one(node)
        return isinstance(given, ast.Call) and _called(given).startswith(
            "get_unverified_header"
        )

    def is_allowed(self, name: str, call: ast.Call) -> bool:
        """Says whether the call runs only when the name is one of ours."""
        return any(
            name in _allowed(guard.test, answer)
            for guard in self.guards
            for answer, block, other in (
                (True, guard.body, guard.orelse),
                (False, guard.orelse, guard.body),
            )
            if _holds(block, call)
            or (_leaves(other) and (guard.end_lineno or 0) < call.lineno)
        )

    def is_from_header(self, call: ast.Call) -> bool:
        """Says whether the token itself chooses the algorithm that checks it, however many names that goes through."""
        algorithms = _argument(call, 2, "algorithms")
        left = [] if algorithms is None else [algorithms]
        seen: set[str] = set()
        while left:
            match node := left.pop():
                case ast.Name(id=name):
                    if name not in seen and not self.is_allowed(name, call):
                        seen.add(name)
                        left.extend(self.values.get(name, []))
                case (
                    ast.Subscript(value=owner, slice=key)
                    | ast.Call(
                        func=ast.Attribute(value=owner, attr="get"), args=[key, *_]
                    )
                ) if self.is_header(owner):
                    # `KEYS[header["kid"]]` finds our key, and that key has its own algorithm.
                    if _text(key) in {None, "alg"}:
                        return True
                case _:
                    left.extend(
                        one
                        for one in ast.iter_child_nodes(node)
                        if isinstance(one, ast.expr)
                    )
        return False

    def is_unchecked(self, call: ast.Call) -> bool:
        """Says whether a `decode` leaves out a part of the check."""
        if any(keyword.arg is None for keyword in call.keywords):
            return False
        options = _entries(self.setting(_argument(call, 3, "options"))) or {}
        algorithms = self.setting(_argument(call, 2, "algorithms"))
        names = (
            algorithms.elts
            if isinstance(algorithms, ast.List | ast.Tuple | ast.Set)
            else [algorithms]
        )
        return (
            any(
                _is_off(options.get(f"verify_{claim}"))
                for claim in ("exp", "aud", "iss")
            )
            or algorithms is None
            or any((_text(name) or "").lower() == "none" for name in names)
            or self.is_from_header(call)
        )

    def is_read_only(self, call: ast.Call) -> bool:
        """Says whether a call reads a token without its signature."""
        name = full_name(call.func, self.imports)
        options = _entries(self.setting(_argument(call, 3, "options"))) or {}
        return name in _READS or (
            name in _DECODES
            and (
                _is_off(options.get("verify_signature"))
                or _is_off(_argument(call, None, "verify"))
            )
        )

    def is_endless(self, claims: ast.expr | None, changed: set[str]) -> bool:
        if isinstance(claims, ast.Name) and claims.id in changed:
            return False
        entries = _entries(self.one(claims))
        return entries is not None and None not in entries and "exp" not in entries


def _tokens(source: Source, scope: Scope, module: dict[str, list[ast.expr]]) -> _Tokens:
    values = _values(scope)
    own = values.keys() | {parameter.arg for parameter in _parameters(scope)}
    guards = [node for node in own_nodes(scope) if isinstance(node, ast.If)]
    settings = {name: given for name, given in module.items() if name not in own}
    return _Tokens(source.imports, values, set(), settings, guards)


def _verified_names(scope: Scope, tokens: _Tokens) -> Iterator[str]:
    """Gives the names of the tokens that a scope verifies, or hands to a function that does."""
    for node in own_nodes(scope):
        if not isinstance(node, ast.Call):
            continue
        name = full_name(node.func, tokens.imports)
        is_checked = name in _HALF_DECODES or (
            name in _DECODES
            and not tokens.is_read_only(node)
            and not tokens.is_unchecked(node)
        )
        if is_checked or _VERIFIES.match(_called(node)):
            yield from filter(None, map(last_name, node.args))


def _check_token_check(source: Source) -> Iterator[Report]:
    if not any("jwt" in name.lower() for name in source.imports.values()):
        return
    class_of = {
        id(method): id(owner)
        for owner in every_node(source.tree)
        if isinstance(owner, ast.ClassDef)
        for method in owner.body
    }
    module = _values(source.tree)
    every = [
        (scope, _tokens(source, scope, module)) for scope in _checked_scopes(source)
    ]
    by_class: dict[int, set[str]] = defaultdict(set)
    for scope, tokens in every:
        tokens.verified.update(_verified_names(scope, tokens))
        by_class[class_of.get(id(scope), id(scope))] |= tokens.verified
    for scope, tokens in every:
        verified = by_class[class_of.get(id(scope), id(scope))]
        yield from _token_reports(source, scope, tokens, verified)


def _token_reports(
    source: Source, scope: Scope, tokens: _Tokens, verified: set[str]
) -> Iterator[Report]:
    changed: set[str] = set()
    # `unverified_claims = jwt.decode(...)` says what it is.
    honest: set[int] = set()
    validates = returns = False
    for node in own_nodes(scope):
        for name, value in _bindings(node):
            if value is not None and _says_so(name):
                honest.add(id(value))
        match node:
            case ast.Assign(targets=[ast.Subscript(value=ast.Name(id=name))]):
                changed.add(name)
            case ast.Call(
                func=ast.Attribute(value=owner, attr="update" | "setdefault")
            ):
                changed.add(last_name(owner) or "")
            case ast.Call(func=ast.Attribute(attr=name)) if name.startswith("validate"):
                validates = True
            case ast.Return(value=ast.Name(id=name)):
                # Whoever gets the claims can check them.
                given = tokens.one(node.value)
                returns |= isinstance(given, ast.Call)
            case ast.Return(value=ast.Call(func=func)):
                returns |= full_name(func, source.imports) in _HALF_DECODES
    says_so = not isinstance(scope, ast.Module) and _says_so(scope.name)
    for node in own_nodes(scope):
        if not isinstance(node, ast.Call):
            continue
        name = full_name(node.func, source.imports)
        token = last_name(node.args[0]) if node.args else None
        if tokens.is_read_only(node):
            is_known = says_so or id(node) in honest or _says_so(token)
            if not is_known and token not in verified:
                yield source.at(node, _TOKEN_UNVERIFIED)
        elif (name in _DECODES and tokens.is_unchecked(node)) or (
            name in _HALF_DECODES and not (validates or returns)
        ):
            yield source.at(node, _TOKEN_UNVERIFIED)
        elif name in _ENCODES:
            claims = _argument(node, _ENCODES[name], "payload", "claims")
            if tokens.is_endless(claims, changed):
                yield source.at(node, _TOKEN_ENDLESS)


TOKEN_CHECK = Rule(
    "token-check",
    "decoding a JWT without verifying it, or signing one with no expiration",
    _check_token_check,
)


# --- fail-open ---

_FAIL_OPEN = (
    "this security check fails open on an error, letting the caller through when "
    "verification breaks: return False or reject the request"
)
_RIGHTS = frozenset({
    "access", "admin", "allow", "allowed", "allows", "auth", "authenticate", "authenticated", "authorize", "authorized",
    "permission", "permissions", "permit", "permitted", "signature", "trusted", "verified", "verify",
})  # fmt: skip
_GUARDED = frozenset({"rate", "limit", "token", "session", "role", "member"})
_DEMANDS = frozenset({"require", "enforce", "ensure", "check"})
# Their yes keeps someone out.
_NEGATED = frozenset({
    "blocked", "denied", "deny", "disabled", "expired", "forbidden", "invalid", "locked", "missing", "needs", "not",
    "refused", "rejected", "revoked", "unauthenticated", "unauthorized", "untrusted",
})  # fmt: skip
# Their no lets someone in, so a store that is down must not say it.
_SHUTS_OUT = re.compile(
    r"_*is_(?:\w+_)?(?:banned|blacklisted|blocked|denylisted|revoked)"
)
_PROTECTS = re.compile(
    r"_*(?:verify|authorize|authenticate)(?:_\w+)?$|compare_digest$|"
    r"_*(?:check|validate|require|enforce)_(?:\w+_)?"
    r"(?:access|auth|credentials|jwt|permissions?|rate_limit|roles?|scopes?|session|signature|token)$"
)
# Nobody gets in by a mail that isn't sent.
_SENDS = frozenset({"email", "mail", "sms"})
_VALUE_ERRORS = re.compile(
    r"(?:Attribute|Index|Key|Lookup|Type|Value)Error$|\w*(?:DoesNotExist|NotFound|NoResultFound)"
)
_NEXT = frozenset({"call_next", "get_response"})
_SAYS = _LEVELS | {"capture_exception", "increment", "incr", "print"}


def _protects(call: ast.Call, imported: dict[str, str]) -> bool:
    """Says whether a call keeps out whoever may not go on, as far as its name says."""
    return full_name(call.func, imported) in _DECODES or (
        _PROTECTS.match(_called(call)) is not None
        and _SENDS.isdisjoint(words(_called(call)))
    )


def _asks_right(scope: Scope) -> bool:
    """Says whether a function is named for what someone may do."""
    if isinstance(scope, ast.Module):
        return False
    parts = words(scope.name)
    return _NEGATED.isdisjoint(parts) and (
        not _RIGHTS.isdisjoint(parts)
        or (parts[0] in _DEMANDS and not _GUARDED.isdisjoint(parts))
    )


def _says(value: ast.expr | None, answer: bool) -> bool:
    """Says whether a value is `True`, or `True, None`."""
    if isinstance(value, ast.Tuple) and value.elts:
        value = value.elts[0]
    return isinstance(value, ast.Constant) and value.value is answer


def _inside(block: list[ast.stmt]) -> tuple[ast.AST, ...]:
    return own_nodes(ast.Module(block, []))


def _answers_after_failure(
    handler: ast.ExceptHandler, answer: bool, returned: set[str]
) -> ast.stmt | None:
    """The statement of a handler that gives the function this answer."""
    for node in _inside(handler.body):
        if isinstance(node, ast.Return) and _says(node.value, answer):
            return node
        if isinstance(node, ast.Assign) and _says(node.value, answer):
            if any(name in returned for name, _ in _bindings(node)):
                return node
    return None


def _is_next_app(call: ast.Call) -> bool:
    """`self.app(scope, receive, send)`, and not an answer such as `refuse(scope, receive, send)`."""
    given = [last_name(arg) for arg in call.args]
    return given == ["scope", "receive", "send"] and not {
        "app",
        "application",
        "next",
    }.isdisjoint(words(_called(call)))


def _hands_on(block: list[ast.stmt]) -> ast.stmt | None:
    """The statement that gives the request to the next handler."""
    return next(
        (
            node
            for node in _inside(block)
            if isinstance(node, ast.Return | ast.Expr) and node.value is not None
            for part in ast.walk(node.value)
            if isinstance(part, ast.Call)
            and (
                (_called(part) in _NEXT and isinstance(node, ast.Return))
                or _is_next_app(part)
            )
        ),
        None,
    )


def _only_says_so(block: list[ast.stmt]) -> bool:
    """Says whether a handler does nothing about an error but write it down."""

    def says(value: ast.expr) -> bool:
        is_awaited = isinstance(value, ast.Await)
        if isinstance(value, ast.Await):
            value = value.value
        if isinstance(value, ast.Constant):
            return True
        if not isinstance(value, ast.Call):
            return False
        name = _called(value)
        # `await logger.aerror(...)` of structlog.
        return name in _SAYS or (is_awaited and name[:1] == "a" and name[1:] in _LEVELS)

    return all(
        isinstance(statement, ast.Pass)
        or (isinstance(statement, ast.Expr) and says(statement.value))
        for statement in block
    )


def _is_ignored(
    scope: Scope, block: list[ast.stmt], follows: bool, imported: dict[str, str]
) -> bool:
    """Says whether the code goes on, as if all were well, when a check in this block raises."""
    checks = [
        node
        for node in _inside(block)
        if isinstance(node, ast.Call) and _protects(node, imported)
    ]
    # After `return verify(token)` only a failure goes on: `for key in keys` tries the next one.
    if not checks or not follows or _leaves(block):
        return False
    names = {name for node in _inside(block) for name, _ in _bindings(node)}
    inside = {id(node) for node in _inside(block)}
    # A result that is used below was not set by a check that raised.
    return not any(
        isinstance(node, ast.Name)
        and node.id in names
        and id(node) not in inside
        and isinstance(node.ctx, ast.Load)
        for node in own_nodes(scope)
    )


def _is_unset(test: ast.expr, scope: Scope, imported: dict[str, str]) -> bool:
    """Says whether a condition asks if the program's own secret is missing."""
    match test:
        case ast.UnaryOp(op=ast.Not(), operand=value):
            pass
        case ast.Compare(
            left=value,
            ops=[ast.Is() | ast.Eq()],
            comparators=[ast.Constant(value=None | "")],
        ):
            pass
        case _:
            return False
    name = _held_name(value, imported)
    return (
        name is not None
        and _is_compared_secret(name)
        and name not in {parameter.arg for parameter in _parameters(scope)}
    )


def _refuses(statement: ast.stmt) -> bool:
    """Says whether a statement ends the work here with nothing to show for it."""
    return isinstance(statement, ast.Raise | ast.Break | ast.Continue) or (
        isinstance(statement, ast.Return)
        and (
            statement.value is None
            or (isinstance(statement.value, ast.Constant) and not statement.value.value)
        )
    )


def _blocks(
    block: list[ast.stmt], follows: bool = False
) -> Iterator[tuple[ast.stmt, bool]]:
    """Gives each statement of a function, and whether the work goes on after it."""
    for at, statement in enumerate(block):
        rest = block[at + 1 :]
        goes_on = not _refuses(rest[0]) if rest else follows
        yield statement, goes_on
        match statement:
            case ast.If():
                parts = [statement.body, statement.orelse]
            case ast.For() | ast.AsyncFor() | ast.While():
                # The next item is other work.
                yield from _blocks(statement.body)
                parts = [statement.orelse]
            case ast.With() | ast.AsyncWith():
                parts = [statement.body]
            case ast.Try() | ast.TryStar():
                bodies = [handler.body for handler in statement.handlers]
                parts = [statement.body, *bodies, statement.orelse, statement.finalbody]
            case ast.Match():
                parts = [case.body for case in statement.cases]
            case _:
                parts = []
        for part in parts:
            yield from _blocks(part, goes_on)


def _suppresses(node: ast.With | ast.AsyncWith, imported: dict[str, str]) -> bool:
    return any(
        full_name(call.func, imported) == "contextlib.suppress"
        for item in node.items
        if isinstance(call := item.context_expr, ast.Call)
    )


def _is_an_answer(handler: ast.ExceptHandler) -> bool:
    """Says whether an error is about the value and not the check: `except ValueError` for what is no address."""
    kinds = handler.type.elts if isinstance(handler.type, ast.Tuple) else [handler.type]
    return all(
        kind is not None and _VALUE_ERRORS.match(last_name(kind) or "")
        for kind in kinds
    )


def _check_fail_open(source: Source) -> Iterator[Report]:
    for scope in _checked_scopes(source):
        asks = _asks_right(scope)
        name = "" if isinstance(scope, ast.Module) else scope.name
        shuts_out = _SHUTS_OUT.match(name) is not None
        if not asks and not _NEGATED.isdisjoint(words(name)) and not shuts_out:
            continue
        returned = {
            node.value.id
            for node in own_nodes(scope)
            if isinstance(node, ast.Return) and isinstance(node.value, ast.Name)
        }
        for statement, follows in _blocks(scope.body):
            yes: ast.stmt | None = None
            match statement:
                case (
                    ast.Try(body=body, handlers=handlers, orelse=orelse)
                    | ast.TryStar(body=body, handlers=handlers, orelse=orelse)
                ):
                    protects = any(
                        isinstance(node, ast.Call) and _protects(node, source.imports)
                        for node in _inside(body)
                    )
                    is_ignored = not orelse and _is_ignored(
                        scope, body, follows, source.imports
                    )
                    for handler in handlers:
                        found = None
                        if shuts_out and not _is_an_answer(handler):
                            found = _answers_after_failure(handler, False, returned)
                        elif (asks or protects) and not shuts_out:
                            found = _answers_after_failure(handler, True, returned)
                        if found is None and protects:
                            found = _hands_on(handler.body)
                        if found is None and is_ignored and _only_says_so(handler.body):
                            found = handler.body[0]
                        if found is not None:
                            yield source.at(found, _FAIL_OPEN)
                case ast.With() | ast.AsyncWith():
                    if _suppresses(statement, source.imports) and _is_ignored(
                        scope, statement.body, follows, source.imports
                    ):
                        yes = statement
                case ast.If(test=test, body=body) if asks:
                    if _is_unset(test, scope, source.imports):
                        yes = next(
                            (
                                one
                                for one in body
                                if isinstance(one, ast.Return)
                                and _says(one.value, True)
                            ),
                            None,
                        )
            if yes is not None:
                yield source.at(yes, _FAIL_OPEN)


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
