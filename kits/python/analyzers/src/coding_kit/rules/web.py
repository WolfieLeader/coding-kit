"""The rules about requests, answers and outbound calls.

Six of them follow one kind of value, such as what a request sends, to a place where it does harm. `_Flow` does
the following, in the order that the code runs, and each rule says what the value is and where it may not go.
The others look at one call, and at what else its function reads.
"""

import ast
import importlib
import re
import warnings
from collections.abc import Callable, Iterable, Iterator
from contextlib import suppress
from http import HTTPStatus
from pathlib import PurePath
from typing import Any

from coding_kit.names import is_secret, signs_in, words
from coding_kit.scope import (
    Function,
    every_node,
    full_name,
    last_name,
    own_nodes,
    scopes,
)
from coding_kit.source import Report, Rule, Source

# A value has the name of the place that it was read from, `args[next]`, and one that is built from two has both.
type _Taint = frozenset[str]
type _State = tuple[dict[str, _Taint], _Taint]

_CLEAN: _Taint = frozenset()
# In a text that is built, beside the names: it holds a tag, or it is a link.
_TAG = "<"
_LINK = "://"

_REQUESTS = frozenset({"request", "req", "websocket", "ws"})
_REQUEST_TYPES = frozenset({"Request", "HttpRequest", "HTTPConnection", "WebSocket"})
_INPUT = frozenset({
    "args", "form", "values", "json", "data", "view_args", "query_params", "path_params", "GET", "POST", "query",
    "match_info", "query_string", "body", "get_json", "get_data", "post", "text", "get_argument",
    "get_query_argument", "get_body_argument", "headers",
})  # fmt: skip
# A link can't change what a browser writes in these.
_BROWSERS_OWN = frozenset({"host", "origin", "referer", "referrer"})
_HOST_HEADERS = frozenset(
    {"host", "x-forwarded-host", "x-forwarded-server", "x-original-host"}
)
_LOOKUPS = frozenset({"get", "getlist", "getall", "getone", "pop"})
_ROUTES = frozenset(
    {
        "get",
        "post",
        "put",
        "patch",
        "delete",
        "head",
        "options",
        "route",
        "api_route",
        "websocket",
    }
)
_MODELS = frozenset({"BaseModel", "SQLModel", "TypedDict", "Struct"})
_INJECTED = frozenset({"Depends", "Security"})
# They give back what they get, in another form.
_FORMS = frozenset({
    "str", "bytes", "repr", "ascii", "format", "dict", "list", "tuple", "sorted", "reversed", "set", "cast", "unquote",
    "unquote_plus", "urljoin", "urlsplit", "urlparse", "urlunsplit", "urlunparse", "URL", "jsonify", "dumps", "loads",
    "b64decode", "urlsafe_b64decode", "dedent",
})  # fmt: skip
_SAME = _LOOKUPS | {
    "strip", "lstrip", "rstrip", "lower", "upper", "casefold", "title", "capitalize", "replace", "encode", "decode",
    "split", "rsplit", "partition", "rpartition", "splitlines", "removeprefix", "removesuffix", "translate",
    "expandtabs", "geturl", "to_dict", "model_dump", "items", "read",
}  # fmt: skip
# What a function is named for, when it holds a value against something of our own: is_safe_url(next).
_OURS = frozenset({
    "safe", "allow", "allowed", "known", "trusted", "our", "ours", "own", "same", "local", "internal", "permitted",
    "registered", "supported", "redirect", "target", "host", "origin",
})  # fmt: skip
_HOST_PARTS = frozenset({"netloc", "hostname", "host", "origin"})
_OTHER_PARTS = frozenset(
    {"scheme", "path", "query", "fragment", "params", "port", "username", "password"}
)
_SITE_START = re.compile(r"https?://[^/\\?#]+[/?#]")
_DOT_HOST = re.compile(r"\.\w")
_MODEL_SUFFIX = re.compile(
    r".+(?:In|Input|Create|Update|Patch|Body|Payload|Form|Filters?|Query|Params|Request)$"
)
# Addresses of somebody else. A browser reads `/\` as `//`.
_FOREIGN = tuple(
    start + host + rest
    for host in (
        "attacker.invalid",
        "evil.com",
        "e.com",
        "e.org",
        "e.net",
        "e.io",
        "e.co",
    )
    for start in ("//", "/\\", "https://", "http://")
    for rest in ("", "/a")
)
# What `re` makes of a pattern. It has no public name.
_parse = importlib.import_module("re._parser").parse


class _Matcher:
    """Finds where a pattern can end in a text, once for each place, so that no pattern takes long.

    `re` tries every way to cut the text in pieces: 2 ** 12 ways for `([a-z]+)*!` and 12 letters.
    """

    def __init__(self, text: str) -> None:
        self.text = text
        self.known: dict[tuple[int, frozenset[int], bool], frozenset[int]] = {}
        # The pattern goes on after the text: `/.*!` after `//e.com/a`.
        self.goes_on = False

    def ends(
        self, parts: Any, starts: frozenset[int], *, folds: bool
    ) -> frozenset[int]:
        """Gives each place where the parts can end, one after the other, from one of the starts."""
        key = (id(parts), starts, folds)
        if key not in self.known:
            now = starts
            for op, given in parts:
                now = self._after(op.name, given, now, folds=folds) if now else now
            self.known[key] = now
        return self.known[key]

    def _after(
        self, op: str, given: Any, starts: frozenset[int], *, folds: bool
    ) -> frozenset[int]:
        match op:
            case "SUBPATTERN":
                _, on, off, parts = given
                folds = (folds or bool(on & re.IGNORECASE)) and not off & re.IGNORECASE
                return self.ends(parts, starts, folds=folds)
            case "ATOMIC_GROUP":
                return self.ends(given, starts, folds=folds)
            case "BRANCH":
                ways = (self.ends(way, starts, folds=folds) for way in given[1])
                return frozenset[int]().union(*ways)
            case "MAX_REPEAT" | "MIN_REPEAT" | "POSSESSIVE_REPEAT":
                return self._repeated(given, starts, folds=folds)
            case "ASSERT" | "ASSERT_NOT":
                behind, parts = given
                goes_on = self.goes_on
                passed = {
                    at
                    for at in starts
                    if self._looks(parts, at, behind, folds=folds) == (op == "ASSERT")
                }
                self.goes_on = goes_on
                return frozenset(passed)
            case "AT":
                return frozenset(at for at in starts if self._is_at(given.name, at))
            case "GROUPREF" | "GROUPREF_EXISTS":
                return frozenset(range(min(starts), len(self.text) + 1))
            case _:
                self.goes_on |= len(self.text) in starts
                return frozenset(
                    at + 1
                    for at in starts
                    if at < len(self.text)
                    and _is_one(op, given, self.text[at], folds=folds)
                )

    def _repeated(
        self, given: Any, starts: frozenset[int], *, folds: bool
    ) -> frozenset[int]:
        least, most, parts = given
        found = frozenset[int]() if least else starts
        now, times = starts, 0
        while now and times < most:
            before, now = now, self.ends(parts, now, folds=folds)
            times += 1
            if times >= least:
                if now <= found:
                    break
                found |= now
            elif now == before:
                return now
        return found

    def _looks(self, parts: Any, at: int, behind: int, *, folds: bool) -> bool:
        if behind > 0:
            return bool(self.ends(parts, frozenset({at}), folds=folds))
        width = parts.getwidth()[0]
        return at >= width and at in self.ends(
            parts, frozenset({at - width}), folds=folds
        )

    def _is_at(self, place: str, at: int) -> bool:
        if "BOUNDARY" in place:
            around = [
                0 <= one < len(self.text) and _is_word(self.text[one])
                for one in (at - 1, at)
            ]
            return (around[0] != around[1]) == (place == "AT_BOUNDARY")
        return at == (0 if "BEGINNING" in place else len(self.text))


def _is_word(letter: str) -> bool:
    return letter.isalnum() or letter == "_"


def _is_one(op: str, given: Any, letter: str, *, folds: bool) -> bool:
    """Says whether one part of a pattern takes the letter: `a`, `.`, `[^a-z]` or `\\d`."""
    letters = {letter, letter.upper(), letter.lower()} if folds else {letter}
    match op:
        case "LITERAL":
            return chr(given) in letters
        case "NOT_LITERAL":
            return chr(given) not in letters
        case "RANGE":
            return any(given[0] <= ord(one) <= given[1] for one in letters)
        case "CATEGORY":
            kind = given.name.removeprefix("CATEGORY_")
            is_it = {"DIGIT": str.isdigit, "SPACE": str.isspace, "WORD": _is_word}
            return is_it[kind.removeprefix("NOT_")](letter) != kind.startswith("NOT_")
        case "IN":
            is_not = given[0][0].name == "NEGATE"
            items = given[1:] if is_not else given
            return is_not != any(
                _is_one(item.name, one, letter, folds=folds) for item, one in items
            )
        case _:  # `.`, as no address has a line in it
            return True


def _is_open_pattern(pattern: str) -> bool:
    """Says whether a regex lets an address of somebody else in, as `/.*` and `/(?:.*)` do."""
    try:
        with warnings.catch_warnings(action="ignore"):
            parts = _parse(pattern)
    except re.error:
        return False
    folds = bool(parts.state.flags & re.IGNORECASE)
    for address in _FOREIGN:
        matcher = _Matcher(address)
        ends = matcher.ends(parts, frozenset({0}), folds=folds)
        if len(address) in ends or (matcher.goes_on and address.endswith("/a")):
            return True
    return False


def _constants(tree: ast.Module) -> dict[str, ast.expr]:
    """Gives what the module's own names hold, for the ones that get one value."""
    found: dict[str, ast.expr] = {}
    for node in tree.body:
        match node:
            case (
                ast.Assign(targets=[ast.Name(id=name)], value=value)
                | ast.AnnAssign(target=ast.Name(id=name), value=ast.expr() as value)
            ):
                found[name] = value
    return found


def _text(node: ast.AST | None, constants: dict[str, ast.expr]) -> str | None:
    """Gives a text that is written in the code, also behind a name of the module."""
    if isinstance(node, ast.Name):
        node = constants.get(node.id)
    match node:
        case ast.Constant(value=str(text)):
            return text
        case ast.Call(
            func=ast.Attribute(attr="compile"), args=[ast.Constant(value=str(text)), *_]
        ):
            return text
        case _:
            return None


def _argument(node: ast.Call, at: int, *names: str) -> ast.expr | None:
    """Gives an argument by its place, or by one of its names."""
    if at < len(node.args):
        return node.args[at]
    return next((one.value for one in node.keywords if one.arg in names), None)


def _parameters(function: Function) -> Iterator[tuple[ast.arg, ast.expr | None]]:
    """Gives each parameter of a function, with its default."""
    given = function.args
    placed = [*given.posonlyargs, *given.args]
    yield from zip(
        placed,
        [None] * (len(placed) - len(given.defaults)) + given.defaults,
        strict=True,
    )
    yield from zip(given.kwonlyargs, given.kw_defaults, strict=True)


def _names_in(node: ast.AST | None) -> set[str]:
    """Gives every name and attribute in an expression."""
    return (
        {name for one in ast.walk(node) if (name := last_name(one))} if node else set()
    )


def _routes(function: Function) -> Iterator[ast.Call]:
    """Gives the decorators that send requests to a function: `@app.get("/users")`."""
    for decorator in function.decorator_list:
        match decorator:
            case ast.Call(func=ast.Attribute(attr=method)) if method in _ROUTES:
                path = _argument(decorator, 0, "path", "rule")
                if isinstance(path, ast.Constant) and str(path.value)[:1] in {"", "/"}:
                    yield decorator


def _headers(node: ast.AST) -> Iterator[tuple[str, ast.expr]]:
    """Gives each header that a node sets on an answer, by its name in lower case, with its value."""
    match node:
        case ast.Assign(
            targets=[ast.Subscript(value=owner, slice=ast.Constant(value=str(name)))],
            value=value,
        ):
            # Django's answer is its own dict of headers: `response["Location"] = url`.
            if last_name(owner) == "headers" or (
                name[:1].isupper() and "response" in (last_name(owner) or "")
            ):
                yield name.lower(), value
        case ast.Call(
            func=ast.Attribute(value=owner, attr=method),
            args=[ast.Constant(value=str(name)), value, *_],
        ):
            if method in {"set_header", "add_header"} or (
                last_name(owner) == "headers"
                and method in {"set", "add", "append", "setdefault"}
            ):
                yield name.lower(), value
        case (
            ast.keyword(arg="headers", value=ast.Dict(keys=keys, values=values))
            | ast.Assign(
                targets=[ast.Name(id="headers")],
                value=ast.Dict(keys=keys, values=values),
            )
        ):
            for key, value in zip(keys, values, strict=True):
                if isinstance(key, ast.Constant) and isinstance(key.value, str):
                    yield key.value.lower(), value


class _Requests:
    """Knows which names of a file stand for a request, and what is read from one."""

    def __init__(self, source: Source) -> None:
        self.imports = source.imports
        self.typed: set[str] = set()

    def enter(self, function: Function) -> None:
        self.typed = {
            one.arg
            for one, _ in _parameters(function)
            if not _REQUEST_TYPES.isdisjoint(_names_in(one.annotation))
        }

    def is_request(self, node: ast.AST) -> bool:
        name = last_name(node)
        if isinstance(node, ast.Name) and (
            full_name(node, self.imports) or ""
        ).startswith("urllib"):
            return False
        return name in _REQUESTS or (isinstance(node, ast.Name) and name in self.typed)

    def read(self, node: ast.AST | None) -> tuple[str, str | None] | None:
        """Gives which part of a request this is, and the key in it: `args`, `next` for `request.args["next"]`."""
        match node:
            case ast.Await(value=value):
                return self.read(value)
            case ast.Attribute(value=owner, attr=part) if self.is_request(owner):
                return part, None
            case ast.Subscript(
                value=ast.Attribute(value=owner, attr=part), slice=key
            ) if self.is_request(owner):
                return part, self._key(key)
            case ast.Call(
                func=ast.Attribute(
                    value=ast.Attribute(value=owner, attr=part), attr=method
                ),
                args=args,
            ):
                if method in _LOOKUPS and args and self.is_request(owner):
                    return part, self._key(args[0])
            case ast.Call(func=ast.Attribute(value=owner, attr=part), args=args) if (
                self.is_request(owner)
            ):
                return part, self._key(args[0]) if args else None
        return None

    @staticmethod
    def _key(node: ast.expr) -> str:
        return (
            node.value
            if isinstance(node, ast.Constant) and isinstance(node.value, str)
            else ast.unparse(node)
        )


class _Flow:
    """Follows one kind of value through each function of a file.

    A check such as `if next not in PAGES: return` takes the value's name out, wherever it is held, on the lines that
    run only after it. A check of how a text is written, `next.startswith("/")`, proves nothing.
    """

    # Whether the value is the name of a site, so that its end can prove whose it is.
    is_host = False
    # The attributes that are a part of the value, or None when each one is.
    parts: frozenset[str] | None = None
    # The types of a parameter that can hold the value.
    texts: frozenset[str] = frozenset({"str"})

    def __init__(self, source: Source) -> None:
        self.file = source
        self.requests = _Requests(source)
        self.constants = _constants(source.tree)
        self.functions = {
            one.name: one
            for one in scopes(source.tree)
            if not isinstance(one, ast.Module)
        }
        self.models = {
            node.name: node
            for node in every_node(source.tree)
            if isinstance(node, ast.ClassDef)
            and any(last_name(base) in _MODELS for base in node.bases)
        }
        self.held: dict[str, _Taint] = {}
        self.imported_models: set[str] = set()
        # The names that got a value since the branch started: only these can differ after it.
        self.changed: set[str] = set()
        self.checked: _Taint = _CLEAN
        self.asking: set[str] = set()
        self.found: set[Report] = set()

    def run(self) -> set[Report]:
        for function in scopes(self.file.tree):
            if isinstance(function, ast.Module):
                continue
            self.requests.enter(function)
            self.function = function
            self.imported_models = set()
            self.held = {name: frozenset({name}) for name in self.given(function)}
            self.checked = _CLEAN
            # A table of a thousand texts that are joined with `+` is nested too deep, and is no handler.
            with suppress(RecursionError):
                self._block(function.body)
        return self.found

    def report(self, node: ast.expr, message: str) -> None:
        self.found.add(self.file.at(node, message))

    # What a rule says of its value.

    def source(self, node: ast.expr) -> _Taint:
        """Gives the names of a value that is read here: by default, what the request sends."""
        read = self.requests.read(node)
        if read is None or read[0] not in _INPUT:
            return _CLEAN
        part, key = read
        if part == "headers" and (key is None or key.lower() in _BROWSERS_OWN):
            return _CLEAN
        return frozenset({f"{part}[{key}]" if key else part})

    def given(self, function: Function) -> Iterator[str]:
        """Gives the parameters that hold the value: by default, the texts that a route takes from the request."""
        routes = list(_routes(function))
        if not routes:
            return
        paths = " ".join(ast.unparse(one) for one in routes)
        for parameter, default in _parameters(function):
            name, annotation = parameter.arg, parameter.annotation
            named = _names_in(annotation)
            if not _INJECTED.isdisjoint(
                named | _names_in(default)
            ) or name in _REQUESTS | {"self", "cls"}:
                continue
            if annotation is None:
                # Flask turns the ID of `/users/<int:id>` into a number.
                if not re.search(rf"<(?:int|float|uuid):{name}>", paths):
                    yield name
            elif not self.texts.isdisjoint(named):
                yield name
            for model in named & self.models.keys():
                for field in self.models[model].body:
                    match field:
                        case ast.AnnAssign(
                            target=ast.Name(id=key), annotation=kind
                        ) if not self.texts.isdisjoint(_names_in(kind)):
                            yield f"{name}.{key}"
            if not (named & self.models.keys()) and any(
                one[:1].isupper()
                and one not in _REQUEST_TYPES
                and _MODEL_SUFFIX.fullmatch(one)
                for one in named
            ):
                self.imported_models.add(name)
                yield name

    def joined(self, pieces: list[str | _Taint]) -> _Taint:
        """Gives the names in a text that is built, from what is written in it and the names of each value."""
        return _CLEAN.union(*(one for one in pieces if not isinstance(one, str)))

    def sink(self, node: ast.AST) -> None:
        """Looks at each expression, in the state that the function is in when it runs."""

    def header(self, name: str, value: ast.expr) -> None:
        """Looks at each header that an answer gets."""

    def returned(self, value: ast.expr) -> None:
        """Looks at what a function returns."""

    def caught(self, handler: ast.ExceptHandler) -> None:
        """Looks at the start of an `except`."""

    # How a value moves.

    def _any(self, nodes: Iterable[ast.expr | None]) -> _Taint:
        return _CLEAN.union(*map(self.taint, nodes))

    def taint(self, node: ast.expr | None) -> _Taint:
        """Gives the names of the values in an expression that nothing has checked yet."""
        return self._taint(node) - self.checked if node else _CLEAN

    def _taint(self, node: ast.expr) -> _Taint:
        if found := self.source(node):
            return found
        match node:
            case ast.Name(id=name):
                return self.held.get(name, _CLEAN)
            case ast.Attribute(value=owner, attr=name):
                if isinstance(owner, ast.Name) and (
                    found := self.held.get(f"{owner.id}.{name}")
                ):
                    return found
                if isinstance(owner, ast.Name) and owner.id in self.imported_models:
                    if name in {"id", "uuid"} or name.endswith(("_id", "_uuid")):
                        return _CLEAN
                    return frozenset({f"{owner.id}.{name}"})
                is_part = self.parts is None or name in self.parts
                return self.taint(owner) if is_part else _CLEAN
            case ast.Subscript(value=owner, slice=key):
                return self._inside(self.taint(owner), key)
            case ast.Call():
                return self._called(node)
            case (
                ast.JoinedStr()
                | ast.TemplateStr()
                | ast.BinOp(op=ast.Add() | ast.Mod())
            ):
                return self.joined(self._known(self.pieces(node)))
            case ast.IfExp(test=test, body=body, orelse=other):
                yes, no = self.checks(test)
                return (self.taint(body) - yes) | (self.taint(other) - no)
            case (
                ast.BoolOp(values=values)
                | ast.Tuple(elts=values)
                | ast.List(elts=values)
                | ast.Set(elts=values)
            ):
                return self._any(values)
            case ast.Dict(values=values):
                return self._any(values)
            case (
                ast.Await(value=value)
                | ast.NamedExpr(value=value)
                | ast.Starred(value=value)
                | ast.FormattedValue(value=value)
                | ast.Interpolation(value=value)
            ):
                return self.taint(value)
            case (
                ast.ListComp(elt=value)
                | ast.GeneratorExp(elt=value)
                | ast.SetComp(elt=value)
            ):
                before = self._state()
                self._comprehend(node.generators)
                found = self.taint(value)
                self.held, self.checked = before
                return found
            case _:
                return _CLEAN

    @staticmethod
    def _inside(held: _Taint, key: ast.expr) -> _Taint:
        """Gives an item its own name, so that a check of `data["id"]` says nothing about `data["next"]`."""
        if isinstance(key, ast.Constant) and isinstance(key.value, str):
            return frozenset(f"{name}[{key.value}]" for name in held)
        return held

    def _called(self, node: ast.Call) -> _Taint:
        name = last_name(node.func)
        given = [*node.args, *(one.value for one in node.keywords)]
        if isinstance(node.func, ast.Attribute):
            if name == "format":
                return self.joined(self._known(self.pieces(node)))
            if name == "join":
                return self._any(given)
            if held := self.taint(node.func.value):
                if name not in _SAME:
                    return _CLEAN
                return (
                    self._inside(held, node.args[0])
                    if name in _LOOKUPS and node.args
                    else held
                )
        return self._any(given) if name in _FORMS else _CLEAN

    def _known(self, pieces: list[str | ast.expr]) -> list[str | _Taint]:
        return [one if isinstance(one, str) else self.taint(one) for one in pieces]

    def pieces(self, node: ast.expr) -> list[str | ast.expr]:
        """Cuts a text that is built into what is written in the code, and what is not."""
        match node:
            case ast.JoinedStr(values=values) | ast.TemplateStr(values=values):
                found = [piece for value in values for piece in self.pieces(value)]
            case ast.FormattedValue(value=value) | ast.Interpolation(value=value):
                return self.pieces(value)
            case ast.BinOp(left=left, op=ast.Add(), right=right):
                found = self.pieces(left) + self.pieces(right)
            case ast.BinOp(left=left, op=ast.Mod(), right=right) if (
                text := _text(left, self.constants)
            ) is not None:
                values = right.elts if isinstance(right, ast.Tuple) else [right]
                found = _filled(
                    re.split(r"%(?:\(\w+\))?[-#0 +\d.]*[a-zA-Z]", text), values
                )
            case ast.Call(
                func=ast.Attribute(value=owner, attr="format"),
                args=args,
                keywords=keywords,
            ):
                text = _text(owner, self.constants)
                values = [*args, *(one.value for one in keywords)]
                if text is None:
                    return [owner, *values]
                found = _filled(re.split(r"\{[^{}]*\}", text), values)
            case _:
                text = _text(node, self.constants)
                return [node if text is None else text]
        whole: list[str | ast.expr] = []
        for piece in found:
            if isinstance(piece, str) and whole and isinstance(whole[-1], str):
                whole[-1] += piece
            elif piece != "":
                whole.append(piece)
        return whole

    # What a check proves.

    def checks(self, test: ast.expr) -> tuple[_Taint, _Taint]:
        """Gives the values that are known to be ours when a test holds, and when it doesn't."""
        match test:
            case ast.UnaryOp(op=ast.Not(), operand=operand):
                yes, no = self.checks(operand)
                return no, yes
            case ast.BoolOp(op=op, values=values):
                yes, no = zip(*map(self.checks, values), strict=True)
                if isinstance(op, ast.And):
                    return _CLEAN.union(*yes), frozenset.intersection(*no)
                return frozenset.intersection(*yes), _CLEAN.union(*no)
            case ast.NamedExpr(value=value) | ast.Await(value=value):
                return self.checks(value)
            case ast.Compare(
                left=left, ops=[ast.In() | ast.NotIn() as op], comparators=[right]
            ):
                found = self._compared(left, right)
                return (found, _CLEAN) if isinstance(op, ast.In) else (_CLEAN, found)
            case ast.Compare(left=left, ops=[op], comparators=[right]):
                found = self._compared(left, right) | self._compared(right, left)
                if isinstance(op, ast.Eq | ast.Is):
                    return found, _CLEAN
                if isinstance(op, ast.NotEq | ast.IsNot):
                    return _CLEAN, found
            # `if {"*", origin} & ORIGINS`
            case ast.BinOp(left=left, op=ast.BitAnd(), right=right):
                return self._compared(left, right) | self._compared(right, left), _CLEAN
            case ast.Call() if self._is_check(test):
                found = self._asked(test)
                called = self.functions.get(last_name(test.func) or "")
                if called and self._says_no(called):
                    return _CLEAN, found
                return found, _CLEAN
        return _CLEAN, _CLEAN

    def _compared(self, value: ast.expr, other: ast.expr) -> _Taint:
        """Gives the value that is held against something of our own, all of it or its host."""
        if self.taint(other):
            return _CLEAN
        match value:
            # `next[0] == "/"`
            case ast.Subscript(
                value=ast.Name() | ast.Attribute(),
                slice=ast.Slice() | ast.Constant(value=int()),
            ):
                return _CLEAN
            case ast.Attribute(attr=part) if part in _OTHER_PARTS:
                return _CLEAN
            # An address with no host can still lead away: `/\evil.example`.
            case ast.Attribute(attr=part) if part in _HOST_PARTS:
                values = (
                    other.elts
                    if isinstance(other, ast.Tuple | ast.List | ast.Set)
                    else [other]
                )
                if any(
                    isinstance(one, ast.Constant) and not one.value for one in values
                ):
                    return _CLEAN
        return self.taint(value)

    def _asked(self, call: ast.Call) -> _Taint:
        owner = call.func.value if isinstance(call.func, ast.Attribute) else None
        return self._any([owner, *call.args, *(one.value for one in call.keywords)])

    def _is_check(self, call: ast.Call) -> bool:
        """Says whether a yes from this call proves that a value is ours."""
        name = last_name(call.func)
        first = call.args[0] if call.args else None
        if isinstance(call.func, ast.Attribute) and self.taint(call.func.value):
            is_host = self.is_host or last_name(call.func.value) in _HOST_PARTS
            return self._proves(name, first, is_host=is_host)
        if name in {"fullmatch", "match"}:
            # `re.fullmatch(PATTERN, next)`, `re.match(PATTERN, next)`, and `PATTERN.match(next)`.
            is_module = full_name(call.func, self.file.imports) == f"re.{name}"
            pattern = (
                first
                if is_module or not isinstance(call.func, ast.Attribute)
                else call.func.value
            )
            if pattern is None or self.taint(pattern):
                return False
            written = _text(pattern, self.constants)
            if name == "match" and not (written or "").endswith(("$", r"\Z", r"\z")):
                return False
            return written is None or not _is_open_pattern(written)
        if name in self.functions:
            return self._is_real(self.functions[name])
        return name is not None and not _OURS.isdisjoint(words(name))

    def _proves(
        self, method: str | None, text: ast.expr | None, *, is_host: bool
    ) -> bool:
        if (
            method not in {"startswith", "endswith"}
            or (method == "endswith" and not is_host)
            or text is None
        ):
            return False
        values = text.elts if isinstance(text, ast.Tuple) else [text]
        if not values:
            return False
        for value in values:
            if self.taint(value):
                return False
            written = _text(value, self.constants)
            # A text from the settings is ours.
            if written is not None and not (
                _SITE_START.match(written)
                if method == "startswith"
                else _DOT_HOST.match(written)
            ):
                return False
        return True

    def _is_real(self, function: Function) -> bool:
        """Says whether a function of this file holds what it gets against something, and not only its first letters."""
        if function.name in self.asking:
            return False
        before = self._state()
        self.asking.add(function.name)
        self.held = {one.arg: frozenset({one.arg}) for one, _ in _parameters(function)}
        self.checked = _CLEAN
        is_named = not _OURS.isdisjoint(words(function.name))
        found = False
        for node in own_nodes(function):
            match node:
                case ast.Assign(targets=[target], value=value):
                    self._give(target, self.taint(value))
                case ast.Compare() | ast.Call() if any(self.checks(node)):
                    found = True
                # It asks something that this file doesn't show, such as a database.
                case ast.Call(func=func, args=args) if is_named and self._any(args):
                    found = found or last_name(func) not in _FORMS | {
                        "len",
                        "bool",
                        "isinstance",
                    }
        self.asking.discard(function.name)
        self.held, self.checked = before
        return found

    def _says_no(self, function: Function) -> bool:
        """Says whether a yes means that a value is not ours: `return urlsplit(link).netloc != HOST`."""
        match function.body[-1]:
            case ast.Return(value=ast.expr() as value):
                before = self._state()
                self.held = {
                    one.arg: frozenset({one.arg}) for one, _ in _parameters(function)
                }
                self.checked = _CLEAN
                self.asking.add(function.name)
                yes, no = self.checks(value)
                self.asking.discard(function.name)
                self.held, self.checked = before
                return bool(no) and not yes
            case _:
                return False

    # The order that the code runs in.

    def _state(self) -> _State:
        return dict(self.held), self.checked

    def _hold(self, name: str, taint: _Taint) -> None:
        self.held[name] = taint
        self.changed.add(name)

    def _merge(self, states: list[_State], changed: set[str]) -> None:
        """Continues after branches: a value is checked only when each of them checked it.

        A name that no branch changed keeps its value, and `taint` takes out what all of them checked.
        """
        self.held = dict(states[0][0])
        for name in changed:
            self.held[name] = _CLEAN.union(
                *(held.get(name, _CLEAN) - checked for held, checked in states)
            )
        self.checked = frozenset.intersection(*(checked for _, checked in states))

    def _branches(self, options: Iterable[tuple[_Taint, list[ast.stmt]]]) -> bool:
        """Runs each branch from the same start, and says whether none of them comes out."""
        held, checked = self._state()
        before, self.changed = self.changed, set()
        ends: list[_State] = []
        for proved, body in options:
            self.held, self.checked = dict(held), checked | proved
            if not self._block(body):
                ends.append((self.held, self.checked))
        if ends:
            self._merge(ends, self.changed)
        before |= self.changed
        self.changed = before
        return not ends

    def _block(self, body: list[ast.stmt]) -> bool:
        """Runs statements, and says whether the lines after them never run."""
        return any(self._statement(statement) for statement in body)

    def _statement(self, node: ast.stmt) -> bool:
        for name, value in _headers(node):
            self.header(name, value)
        match node:
            case ast.Assign(targets=targets, value=value):
                self._visit(value)
                for target in targets:
                    self._assign(target, value)
            case ast.AnnAssign(target=target, value=ast.expr() as value):
                self._visit(value)
                self._assign(target, value)
            case ast.AugAssign(target=target, value=value):
                self._visit(value)
                self._give(target, self.taint(target) | self.taint(value))
            case ast.Return(value=value) | ast.Raise(exc=value):
                self._visit(value)
                if isinstance(node, ast.Return) and value:
                    self.returned(value)
                return True
            case ast.Continue() | ast.Break():
                return True
            case ast.Expr(value=value):
                self._visit(value)
                call = value.value if isinstance(value, ast.Await) else value
                if isinstance(call, ast.Call):
                    if last_name(call.func) in {"abort", "exit"}:
                        return True
                    # `require_known_host(host)` raises.
                    if self._is_check(call):
                        self.checked |= self._asked(call)
                    match call:
                        # `page.append(f"<li>{name}</li>")`
                        case ast.Call(
                            func=ast.Attribute(
                                value=ast.Name(id=name) as owner, attr=method
                            ),
                            args=args,
                        ) if method in {"append", "extend", "insert"}:
                            self._hold(name, self.taint(owner) | self._any(args))
            case ast.Assert(test=test):
                self.checked |= self.checks(test)[0]
            case ast.If(test=test, body=body, orelse=other):
                self._visit(test)
                yes, no = self.checks(test)
                return self._branches([(yes, body), (no, other)])
            case ast.While(test=test, body=body, orelse=other):
                self._visit(test)
                self._branches([(self.checks(test)[0], body), (_CLEAN, other)])
            case (
                ast.For(target=target, iter=value, body=body, orelse=other)
                | ast.AsyncFor(target=target, iter=value, body=body, orelse=other)
            ):
                self._visit(value)
                self._give(target, self.taint(value))
                self._branches([(_CLEAN, body), (_CLEAN, other)])
            case (
                ast.With(items=items, body=body) | ast.AsyncWith(items=items, body=body)
            ):
                for item in items:
                    self._visit(item.context_expr)
                    self._give(item.optional_vars, self.taint(item.context_expr))
                return self._block(body)
            case ast.Try() | ast.TryStar():
                return self._try(node)
            case ast.Match(subject=subject, cases=cases):
                self._visit(subject)
                return self._match(self.taint(subject), cases)
        return False

    def _try(self, node: ast.Try | ast.TryStar) -> bool:
        before = self._state()
        outside, self.changed = self.changed, set()
        ends = (
            []
            if self._block(node.body) or self._block(node.orelse)
            else [self._state()]
        )
        for handler in node.handlers:
            # It may have stopped at any line.
            self._merge([before, (self.held, before[1])], self.changed)
            self.caught(handler)
            if not self._block(handler.body):
                ends.append(self._state())
        if ends:
            self._merge(ends, self.changed)
        outside |= self.changed
        self.changed = outside
        return self._block(node.finalbody) or not ends

    def _match(self, subject: _Taint, cases: list[ast.match_case]) -> bool:
        options: list[tuple[_Taint, list[ast.stmt]]] = []
        for case in cases:
            names = [
                one.name
                for one in ast.walk(case.pattern)
                if isinstance(one, ast.MatchAs) and one.name
            ]
            for name in names:
                self._hold(name, subject)
            is_value = isinstance(
                case.pattern, ast.MatchValue | ast.MatchSingleton
            ) or (
                isinstance(case.pattern, ast.MatchOr)
                and all(
                    isinstance(one, ast.MatchValue | ast.MatchSingleton)
                    for one in case.pattern.patterns
                )
            )
            yes = self.checks(case.guard)[0] if case.guard else _CLEAN
            options.append((yes | (subject if is_value else _CLEAN), case.body))
        if not isinstance(cases[-1].pattern, ast.MatchAs) or cases[-1].guard:
            options.append((_CLEAN, []))
        return self._branches(options)

    def _assign(self, target: ast.expr, value: ast.expr) -> None:
        match target, value:
            case ast.Tuple(elts=targets), ast.Tuple(elts=values) if len(targets) == len(
                values
            ):
                for one, given in [
                    (one, self.taint(given))
                    for one, given in zip(targets, values, strict=True)
                ]:
                    self._give(one, given)
            case _:
                self._give(target, self.taint(value))

    def _give(self, target: ast.expr | None, taint: _Taint) -> None:
        match target:
            case ast.Name(id=name):
                self._hold(name, taint)
            case ast.Attribute(value=ast.Name(id=owner), attr=name):
                self._hold(f"{owner}.{name}", taint)
            case ast.Tuple(elts=targets) | ast.List(elts=targets):
                for one in targets:
                    self._give(one, taint)

    def _comprehend(self, generators: list[ast.comprehension]) -> None:
        for one in generators:
            self._give(one.target, self.taint(one.iter))
            for test in one.ifs:
                self.checked |= self.checks(test)[0]

    def _visit(self, node: ast.AST | None) -> None:
        """Shows each expression to the rule, in the state that it runs in."""
        if node is None:
            return
        before = self.checked
        match node:
            case ast.IfExp(test=test, body=body, orelse=other):
                self._visit(test)
                yes, no = self.checks(test)
                for proved, value in ((yes, body), (no, other)):
                    self.checked = before | proved
                    self._visit(value)
            case ast.BoolOp(op=op, values=values):
                for value in values:
                    self._visit(value)
                    yes, no = self.checks(value)
                    self.checked |= yes if isinstance(op, ast.And) else no
            case ast.NamedExpr(target=target, value=value):
                self._visit(value)
                self._give(target, self.taint(value))
            case ast.ListComp() | ast.GeneratorExp() | ast.SetComp() | ast.DictComp():
                held = dict(self.held)
                self._comprehend(node.generators)
                self._children(node)
                self.held = held
            case _:
                self.sink(node)
                for name, value in _headers(node):
                    self.header(name, value)
                self._children(node)
        self.checked = before

    def _children(self, node: ast.AST) -> None:
        for child in ast.iter_child_nodes(node):
            self._visit(child)


def _filled(texts: list[str], values: list[ast.expr]) -> list[str | ast.expr]:
    """Puts the values between the texts of a format."""
    found: list[str | ast.expr] = []
    for at, text in enumerate(texts):
        found.append(text)
        if at < len(values):
            found.append(values[at])
    return found


def _rule(
    name: str,
    says: str,
    check: Callable[[Source], Iterable[Report]],
    hints: re.Pattern[str],
) -> Rule:
    """Makes a rule that leaves out tests, and each file without a word that it needs."""

    def read(source: Source) -> Iterable[Report]:
        return () if source.is_test or not hints.search(source.text) else check(source)

    return Rule(name, says, read)


# bounded-read

_UNPACKS = re.compile(r"(?:compression\.)?(?:gzip|zlib|bz2|lzma|zstd)\.decompress")
_UNPACKERS = frozenset({
    "zlib.decompressobj", "bz2.BZ2Decompressor", "lzma.LZMADecompressor", "compression.zlib.decompressobj",
    "compression.bz2.BZ2Decompressor", "compression.lzma.LZMADecompressor", "compression.zstd.ZstdDecompressor",
})  # fmt: skip
_READERS = frozenset({
    "gzip.GzipFile", "bz2.BZ2File", "lzma.LZMAFile",
    "compression.gzip.GzipFile", "compression.bz2.BZ2File", "compression.lzma.LZMAFile", "compression.zstd.ZstdFile",
})  # fmt: skip
_OPENERS = frozenset({
    "gzip.open", "bz2.open", "lzma.open",
    "compression.gzip.open", "compression.bz2.open", "compression.lzma.open", "compression.zstd.open",
})  # fmt: skip
# Whoever packs what these read can already run code here.
_RUNS_IT = frozenset({"cloudpickle.loads", "dill.loads", "pickle.loads"})
_APPS = frozenset({"fastapi.FastAPI", "starlette.applications.Starlette"})
_DECRYPTED = "decrypted"
_LIMITS = re.compile(
    r"(?i)content[-_]length|max_?(?:body|upload|content|file)|(?:body|upload|size)_?limit|limit_?(?:body|upload|size)"
    r"|\.size\b[^\n]*[<>]|[<>][^\n]*\.size\b"
)
_UNPACK_MESSAGE = (
    "a few kilobytes can unpack to gigabytes and take all the memory: pass a max_length to "
    "zlib.decompressobj(wbits=31).decompress(), or read at most that many bytes"
)
_BODY_MESSAGE = (
    "a caller can send as much as they like, and this keeps all of it in memory: refuse a large Content-Length, "
    "and count the bytes of request.stream() or read(size)"
)


def _bounded_read(source: Source) -> Iterator[Report]:
    # A middleware can limit every body, and is added where the app is made. A file of routes can't show that it isn't.
    makes_app = any(
        isinstance(node, ast.Call) and full_name(node.func, source.imports) in _APPS
        for node in every_node(source.tree)
    )
    has_file_limit = _LIMITS.search(source.text) is not None
    has_body_limit = not makes_app or has_file_limit
    trusted = {
        id(node.args[0])
        for node in every_node(source.tree)
        if isinstance(node, ast.Call)
        and node.args
        and full_name(node.func, source.imports) in _RUNS_IT
    }
    for scope in scopes(source.tree):
        made: dict[str, str] = {}
        requests: set[str] = set()
        uploads: set[str] = set()
        if not isinstance(scope, ast.Module):
            for parameter, _ in _parameters(scope):
                types = {
                    source.imports.get(name, "")
                    for name in _names_in(parameter.annotation)
                }
                if types & {
                    "fastapi.Request",
                    "fastapi.requests.Request",
                    "starlette.requests.Request",
                }:
                    requests.add(parameter.arg)
                if types & {
                    "fastapi.UploadFile",
                    "starlette.datastructures.UploadFile",
                }:
                    uploads.add(parameter.arg)

        def kind(node: ast.expr, made: dict[str, str] = made) -> str | None:
            if isinstance(node, ast.Call):
                if "decrypt" in words(last_name(node.func) or ""):
                    return _DECRYPTED
                called = full_name(node.func, source.imports)
                # A path mostly names a file of our own.
                is_reader = called in _OPENERS and node.args and _is_sent(node.args[0])
                return "gzip.GzipFile" if is_reader else called
            return made.get(node.id) if isinstance(node, ast.Name) else None

        counted = _counted(scope)
        for node in own_nodes(scope):
            match node:
                case (
                    ast.Assign(targets=[ast.Name(id=name)], value=value)
                    | ast.AnnAssign(target=ast.Name(id=name), value=ast.expr() as value)
                    | ast.withitem(context_expr=value, optional_vars=ast.Name(id=name))
                ):
                    made[name] = kind(value) or ""
                case ast.For(target=ast.Name(id=name), iter=ast.Name(id=files)) if (
                    files in uploads
                ):
                    uploads.add(name)
                case ast.Call(func=func, args=args):
                    called = full_name(func, source.imports) or ""
                    if (
                        _UNPACKS.fullmatch(called)
                        and id(node) not in trusted
                        and not (
                            args
                            and (_is_written(args[0]) or kind(args[0]) == _DECRYPTED)
                        )
                    ):
                        yield source.at(node, _UNPACK_MESSAGE)
                    elif (
                        called == "shutil.copyfileobj"
                        and args
                        and kind(args[0]) in _READERS
                    ):
                        yield source.at(node, _UNPACK_MESSAGE)
                    match func:
                        case ast.Attribute(value=owner, attr="decompress") if (
                            kind(owner) in _UNPACKERS
                        ):
                            if (
                                _argument(node, 1, "max_length") is None
                                and id(node) not in counted
                            ):
                                yield source.at(node, _UNPACK_MESSAGE)
                        case ast.Attribute(value=owner, attr="read") if kind(
                            owner
                        ) in _READERS and not _size(node):
                            yield source.at(node, _UNPACK_MESSAGE)
                        case ast.Attribute(value=ast.Name(id=name), attr="body") if (
                            name in requests and not has_body_limit
                        ):
                            yield source.at(node, _BODY_MESSAGE)
                        case (
                            ast.Attribute(value=ast.Name(id=name), attr="read")
                            | ast.Attribute(
                                value=ast.Attribute(
                                    value=ast.Name(id=name), attr="file"
                                ),
                                attr="read",
                            )
                        ) if name in uploads and not has_file_limit and not _size(node):
                            yield source.at(node, _BODY_MESSAGE)


def _counted(scope: ast.Module | Function) -> set[int]:
    """Gives each `decompress` in a loop that adds up what comes out, and stops when that is too much.

    What came in says nothing: `total += len(chunk)` stays small while each chunk unpacks to a thousand times more.
    """
    found: set[int] = set()
    for loop in own_nodes(scope):
        if not isinstance(loop, ast.For | ast.AsyncFor | ast.While):
            continue
        nodes = [node for one in loop.body for node in ast.walk(one)]
        for call in nodes:
            if (
                isinstance(call, ast.Call)
                and last_name(call.func) == "decompress"
                and _stops_at(loop, nodes, _totals(nodes, call))
            ):
                found.add(id(call))
    return found


def _totals(nodes: list[ast.AST], call: ast.Call) -> set[str]:
    """Gives the names that grow by what a call gives: `out` of `out += call`, `total` of `total += len(data)`."""
    held: set[str] = set()

    def has_output(value: ast.expr) -> bool:
        return any(
            one is call or (isinstance(one, ast.Name) and one.id in held)
            for one in ast.walk(value)
        )

    for node in nodes:
        match node:
            case (
                ast.Assign(targets=[ast.Name(id=name)], value=value)
                | ast.NamedExpr(target=ast.Name(id=name), value=value)
            ) if has_output(value):
                held.add(name)
    totals: set[str] = set()
    for node in nodes:
        match node:
            case (
                ast.AugAssign(target=ast.Name(id=name), op=ast.Add(), value=value)
                | ast.Call(
                    func=ast.Attribute(
                        value=ast.Name(id=name), attr="extend" | "write"
                    ),
                    args=[value],
                )
            ) if has_output(value):
                totals.add(name)
            # `total = total + len(data)`
            case (
                ast.Assign(
                    targets=[ast.Name(id=name)],
                    value=ast.BinOp(
                        left=ast.Name(id=before), op=ast.Add(), right=value
                    ),
                )
                | ast.NamedExpr(
                    target=ast.Name(id=name),
                    value=ast.BinOp(
                        left=ast.Name(id=before), op=ast.Add(), right=value
                    ),
                )
            ) if name == before and has_output(value):
                totals.add(name)
    return totals


def _stops_at(
    loop: ast.For | ast.AsyncFor | ast.While, nodes: list[ast.AST], totals: set[str]
) -> bool:
    """Says whether a loop leaves when one of the totals is over a limit."""

    def is_over(test: ast.expr) -> bool | None:
        """Says whether a test holds above the limit or below it, and None when it is about something else."""
        match test:
            # `if LIMIT and total > LIMIT`
            case ast.BoolOp(values=values):
                return next(
                    (over for one in values if (over := is_over(one)) is not None), None
                )
            case ast.Compare(left=left, ops=[op], comparators=[right]):
                for one, over, under in (
                    (left, ast.Gt | ast.GtE, ast.Lt | ast.LtE),
                    (right, ast.Lt | ast.LtE, ast.Gt | ast.GtE),
                ):
                    if any(
                        isinstance(part, ast.Name) and part.id in totals
                        for part in ast.walk(one)
                    ):
                        return (
                            True
                            if isinstance(op, over)
                            else False
                            if isinstance(op, under)
                            else None
                        )
        return None

    if isinstance(loop, ast.While) and is_over(loop.test) is False:
        return True
    for node in nodes:
        if isinstance(node, ast.If) and (over := is_over(node.test)) is not None:
            leaves = node.body if over else node.orelse
            if leaves and isinstance(leaves[-1], ast.Raise | ast.Return | ast.Break):
                return True
    return False


def _size(node: ast.Call) -> ast.expr | None:
    """Gives how much a `read` takes. `read(-1)` takes everything."""
    size = _argument(node, 0, "size")
    return None if size and ast.unparse(size) in {"-1", "None"} else size


def _is_sent(data: ast.expr) -> bool:
    """Says whether this holds data that came from elsewhere: `BytesIO(data)`, or the `file` of an upload."""
    name = last_name(data.func) if isinstance(data, ast.Call) else last_name(data)
    return name == "BytesIO" or (isinstance(data, ast.Attribute) and name == "file")


def _is_written(data: ast.expr) -> bool:
    """Says whether the data is in the program: a text, a constant, or a file that the code names."""
    match data:
        case ast.Constant():
            return True
        case ast.Name(id=name):
            return name.isupper()
        case ast.Call(
            func=ast.Attribute(
                value=ast.Call(func=func, args=[ast.Constant()]), attr="read_bytes"
            )
        ):
            return last_name(func) == "Path"
        case _:
            return False


# code-from-input

_CODE_MESSAGE = (
    "a request picks the code that runs here, as our server: pick it from a dict of our own, "
    "and give the request's text to a template as a value"
)
# The place and the name of the argument that is code, or that names it.
_LOADS = {
    "importlib.import_module": (0, "name"),
    "importlib.util.spec_from_file_location": (1, "location"),
    "runpy.run_module": (0, "mod_name"),
    "runpy.run_path": (0, "path_name"),
    "jinja2.Template": (0, "source"),
    "mako.template.Template": (0, "text"),
    "django.template.Template": (0, "template_string"),
    "flask.render_template_string": (0, "source"),
    "quart.render_template_string": (0, "source"),
}
_RUNS = frozenset({"eval", "exec", "compile", "__import__"})
_JINJA_ENVS = frozenset(
    {
        "jinja2.Environment",
        "jinja2.environment.Environment",
        "jinja2.sandbox.SandboxedEnvironment",
        "jinja2.sandbox.ImmutableSandboxedEnvironment",
    }
)


def _jinja_env_names(scope: ast.Module | Function, imports: dict[str, str]) -> set[str]:
    """Names bound to a Jinja2 Environment or SandboxedEnvironment in a scope."""
    found: set[str] = set()
    if not isinstance(scope, ast.Module):
        for parameter, _ in _parameters(scope):
            if any(
                (full_name(one, imports) or "") in _JINJA_ENVS
                for one in ast.walk(parameter.annotation or ast.Constant(None))
                if isinstance(one, ast.Name | ast.Attribute)
            ):
                found.add(parameter.arg)
    for node in own_nodes(scope):
        match node:
            case (
                ast.Assign(targets=[target], value=ast.Call(func=func))
                | ast.AnnAssign(target=target, value=ast.Call(func=func))
            ) if (full_name(func, imports) or "") in _JINJA_ENVS:
                if name := last_name(target):
                    found.add(name)
    return found


class _Code(_Flow):
    def __init__(self, source: Source) -> None:
        super().__init__(source)
        self.module_envs = _jinja_env_names(source.tree, source.imports)
        self.envs: set[str] = set()

    def given(self, function: Function) -> Iterator[str]:
        self.envs = self.module_envs | _jinja_env_names(function, self.file.imports)
        yield from super().given(function)

    def sink(self, node: ast.AST) -> None:
        if not isinstance(node, ast.Call):
            return
        code = None
        if place := _LOADS.get(full_name(node.func, self.file.imports) or ""):
            code = _argument(node, *place)
        match node.func:
            case ast.Name(id=name) if (
                name in _RUNS and name not in self.file.imports | self.functions
            ):
                code = _argument(node, 0)
            case ast.Attribute(value=owner, attr="from_string"):
                is_env = (
                    (
                        isinstance(owner, ast.Call)
                        and (full_name(owner.func, self.file.imports) or "")
                        in _JINJA_ENVS
                    )
                    or (last_name(owner) in self.envs)
                    or any(
                        {"env", "environment", "jinja", "engine", "templates"}
                        & {*words(one)}
                        for one in _names_in(owner)
                    )
                )
                if is_env:
                    code = _argument(node, 0, "source", "template_code")
        if self.taint(code):
            self.report(node, _CODE_MESSAGE)


# error-text

_ERROR_MESSAGE = (
    "an internal error's text can name hosts, tables and values, and the caller reads it: "
    "log the error, and answer with a fixed text"
)
_DEBUG_MESSAGE = (
    "with debug on, the app answers a crash with its traceback and variables, and the caller reads them: "
    "take debug from the settings, and keep it off in production"
)
_SERVER_ERRORS = frozenset(one.name for one in HTTPStatus if one.is_server_error)
# The place of the status in what makes an answer. The rest of its arguments is what the caller reads.
_STATUS_AT = {
    "HTTPException": 0, "abort": 0, "Response": 1, "JSONResponse": 1, "ORJSONResponse": 1, "PlainTextResponse": 1,
    "HTMLResponse": 1, "HttpResponse": 2, "JsonResponse": 9, "json_response": 9, "make_response": 1,
}  # fmt: skip
_ALWAYS_SERVER_ERRORS = frozenset(
    {"HttpResponseServerError", "HTTPInternalServerError", "InternalServerError"}
)
_ERROR_TEXTS = frozenset({
    "args", "message", "msg", "reason", "orig", "stderr", "stdout", "output", "strerror", "diag", "pgerror", "doc",
    "__cause__", "__context__",
})  # fmt: skip


# Its message gives the line and the column of a text that is no JSON. These fields of it hold that whole text, and the
# error that it came from.
_SAYS_WHERE = frozenset({"json.JSONDecodeError", "json.decoder.JSONDecodeError"})
_HOLDS_MORE = frozenset({"doc", "__cause__", "__context__"})
# Marks the name of such an error, also when another name holds it: its message is safe to send.
_WHERE = " (where)"
_ERROR_BODIES = frozenset({
    None, "detail", "content", "data", "text", "body", "description", "response", "error", "message",
})  # fmt: skip


def _is_server_error(node: ast.expr | None) -> bool:
    if isinstance(node, ast.Constant):
        return isinstance(node.value, int) and 500 <= node.value <= 599
    name = (last_name(node) if node else None) or ""
    return name.startswith("HTTP_5") or name in _SERVER_ERRORS


def _asks_debug(test: ast.expr) -> bool:
    """Says whether a yes means that debugging is on. Whoever turned it on reads their own errors."""
    return not isinstance(test, ast.UnaryOp) and any(
        "debug" in words(name) for name in _names_in(test)
    )


class _Errors(_Flow):
    parts = _ERROR_TEXTS

    def __init__(self, source: Source) -> None:
        super().__init__(source)
        self.classes = {
            node.name
            for node in every_node(source.tree)
            if isinstance(node, ast.ClassDef)
        }

    def source(self, node: ast.expr) -> _Taint:
        if isinstance(node, ast.Call):
            called = full_name(node.func, self.file.imports) or ""
            if called.startswith("traceback.format_") or called == "sys.exc_info":
                return frozenset({"traceback"})
        return _CLEAN

    def given(self, function: Function) -> Iterator[str]:
        parameters = [one for one, _ in _parameters(function)]
        is_handler = any(
            isinstance(one, ast.Call)
            and last_name(one.func) in {"errorhandler", "exception_handler"}
            for one in function.decorator_list
        )
        if is_handler and parameters:
            yield parameters[-1].arg
        for one in parameters:
            if any(
                name.endswith(("Error", "Exception")) and not self._is_own(name)
                for name in _names_in(one.annotation)
            ):
                yield one.arg

    def caught(self, handler: ast.ExceptHandler) -> None:
        kinds = handler.type
        each = kinds.elts if isinstance(kinds, ast.Tuple) else [kinds]
        left = [one for one in each if not (one and self._is_own(last_name(one) or ""))]
        says_where = all(
            one and full_name(one, self.file.imports) in _SAYS_WHERE for one in left
        )
        if handler.name:
            name = handler.name + _WHERE * says_where
            self._hold(handler.name, frozenset({name}) if left else _CLEAN)

    def _taint(self, node: ast.expr) -> _Taint:
        found = super()._taint(node)
        if isinstance(node, ast.Attribute) and node.attr in _HOLDS_MORE:
            return frozenset(name.removesuffix(_WHERE) for name in found)
        return found

    def _tells(self, nodes: Iterable[ast.expr]) -> bool:
        """Says whether an answer with these has the text of an error."""
        return any(not name.endswith(_WHERE) for name in self._any(nodes))

    def _is_own(self, name: str) -> bool:
        """Says whether the project wrote this class, and so what its message says."""
        module = self.file.imports.get(name, "").partition(".")[0]
        return name in self.classes or (
            name in self.file.imports
            and (not module or module in PurePath(self.file.path).parts)
        )

    def checks(self, test: ast.expr) -> tuple[_Taint, _Taint]:
        if _asks_debug(test):
            return _CLEAN.union({"traceback"}, *self.held.values()), _CLEAN
        return super().checks(test)

    def sink(self, node: ast.AST) -> None:
        if not isinstance(node, ast.Call):
            return
        name = last_name(node.func) or ""
        at = _STATUS_AT.get(name)
        status = (
            None if at is None else _argument(node, at, "status_code", "status", "code")
        )
        if name not in _ALWAYS_SERVER_ERRORS and not _is_server_error(status):
            return
        named = [one.value for one in node.keywords if one.arg in _ERROR_BODIES]
        told = [one for one in [*node.args, *named] if one is not status]
        if self._tells(told):
            self.report(node, _ERROR_MESSAGE)

    def returned(self, value: ast.expr) -> None:
        # Flask: `return {"error": str(error)}, 500`.
        match value:
            case ast.Tuple(elts=[body, status, *_]) if _is_server_error(
                status
            ) and self._tells([body]):
                self.report(value, _ERROR_MESSAGE)


def _debug_apps(source: Source) -> Iterator[Report]:
    """Finds a Starlette or FastAPI app whose debug mode is on for everyone."""

    def is_app(node: ast.expr | None) -> bool:
        return (
            isinstance(node, ast.Call) and full_name(node.func, source.imports) in _APPS
        )

    apps: set[str] = set()
    debugging: set[int] = set()
    for node in every_node(source.tree):
        match node:
            case (
                ast.Assign(targets=[ast.Name(id=name)], value=value)
                | ast.AnnAssign(target=ast.Name(id=name), value=value)
            ) if is_app(value):
                apps.add(name)
            case ast.If(test=test) | ast.IfExp(test=test) if _asks_debug(test):
                body = node.body if isinstance(node, ast.If) else [node.body]
                debugging |= {id(one) for line in body for one in ast.walk(line)}
    for node in every_node(source.tree):
        if id(node) in debugging:
            continue
        match node:
            case ast.Call(keywords=keywords) if is_app(node) and any(
                one.arg == "debug" and ast.unparse(one.value) == "True"
                for one in keywords
            ):
                yield source.at(node, _DEBUG_MESSAGE)
            case ast.Assign(
                targets=[ast.Attribute(value=ast.Name(id=name), attr="debug")],
                value=ast.Constant(value=True),
            ) if name in apps:
                yield source.at(node, _DEBUG_MESSAGE)


def _error_text(source: Source) -> Iterator[Report]:
    yield from _Errors(source).run()
    yield from _debug_apps(source)


# known-origin

_PART_MESSAGE = (
    "a longer name passes this check too, and anyone can register one: "
    'compare the whole origin, `origin in ORIGINS`, or a parsed host with `host.endswith(".example.com")`'
)
_REFLECT_MESSAGE = (
    "every site gets an answer that it may read with the visitor's cookie: "
    "send the origin back only after you found it in your own list"
)
_SITE = re.compile(r"(?:https?://)?(?:localhost|[\w-]+(?:\.[\w-]+)+)")
_REGEX_SITE = re.compile(r"[\w-]+\\?\.[a-zA-Z]{2,}")
# It asks for some text, or only for the scheme.
_ANY_SITE = re.compile(r"\^?(?:https?\??:(?:/|\\/){2})?\(?\.[*+]\??\)?(?:\$|\\[Zz])?")
_WILD = re.compile(r"(?:\.|\[\^?[^\]]*\]|\\[Sw])[*+]\??\)?(?=[\w-]+\\?\.[a-zA-Z]{2,})")


def _origin_name(node: ast.expr, requests: _Requests) -> str | None:
    """Says that an expression is an origin, a referer or a host, by its name or by the header that it reads."""
    read = requests.read(node)
    if read and read[0] == "headers" and read[1]:
        name = read[1]
    elif (
        isinstance(node, ast.Call)
        and isinstance(node.func, ast.Attribute)
        and node.func.attr in _SAME
    ):
        return _origin_name(node.func.value, requests)
    elif isinstance(node, ast.BoolOp):
        return _origin_name(node.values[0], requests)
    else:
        name = last_name(node) or ""
    match words(name)[-1]:
        case "origin":
            return "origin"
        case "referer" | "referrer":
            return "referer"
        case "host" | "hostname" | "netloc" | "domain":
            return "host"
        case _:
            return None


def _is_partial(method: str, kind: str, text: str) -> bool:
    """Says whether another site's name can pass a check for a text."""
    if not _SITE.match(text) or text in {"http://", "https://"}:
        return False
    if method == "endswith":
        return kind != "referer" and _SITE.fullmatch(text) is not None
    if kind == "host":
        return False
    # `https://example.com/` and `http://localhost:` go on after the name.
    return method != "startswith" or _SITE.fullmatch(text) is not None


def _is_loose(pattern: str, *, is_whole: bool) -> bool:
    """Says whether a pattern for a site lets a longer name in."""
    if not _REGEX_SITE.search(pattern):
        return False
    is_open = not is_whole and re.search(r"(?:\$|\\[Zz]|[/:])\)?$", pattern) is None
    return is_open or _WILD.search(pattern) is not None


def _allows_all(node: ast.Call, source: Source, constants: dict[str, ast.expr]) -> bool:
    """Says whether a CORS middleware sends each origin back, with credentials."""
    named = {one.arg: one.value for one in node.keywords}

    def is_star(name: str) -> bool:
        value = named.get(name)
        if isinstance(value, ast.Name):
            value = constants.get(value.id)
        values = (
            value.elts if isinstance(value, ast.List | ast.Tuple | ast.Set) else [value]
        )
        texts = [text for one in values if (text := _text(one, constants))]
        return any(text == "*" or _ANY_SITE.fullmatch(text) for text in texts)

    def is_on(name: str) -> bool:
        return (
            isinstance(value := named.get(name), ast.Constant) and value.value is True
        )

    if last_name(node.func) == "CORSMiddleware" or any(
        last_name(one) == "CORSMiddleware" for one in node.args
    ):
        return is_on("allow_credentials") and (
            is_star("allow_origins") or is_star("allow_origin_regex")
        )
    if full_name(node.func, source.imports) in {
        "flask_cors.CORS",
        "flask_cors.cross_origin",
    }:
        # Its default is every origin.
        is_open = named.keys().isdisjoint({"origins", "resources", None}) or is_star(
            "origins"
        )
        return is_on("supports_credentials") and is_open
    return False


def _partial_checks(source: Source) -> Iterator[Report]:
    constants = _constants(source.tree)
    requests = _Requests(source)
    for node in every_node(source.tree):
        match node:
            case ast.Compare(
                left=left, ops=[ast.In() | ast.NotIn()], comparators=[right]
            ):
                kind, text = _origin_name(right, requests), _text(left, constants)
                if kind and text and _is_partial("in", kind, text):
                    yield source.at(node, _PART_MESSAGE)
                # `origin in "https://example.com"` is true for `https://example.co`.
                elif (
                    _origin_name(left, requests) == "origin"
                    and _text(right, constants) is not None
                ):
                    yield source.at(node, _PART_MESSAGE)
            case ast.Call(
                func=ast.Attribute(value=owner, attr=method), args=[first, *rest]
            ):
                if method in {"startswith", "endswith", "find", "index"} and (
                    kind := _origin_name(owner, requests)
                ):
                    values = first.elts if isinstance(first, ast.Tuple) else [first]
                    texts = [_text(one, constants) for one in values]
                    if any(text and _is_partial(method, kind, text) for text in texts):
                        yield source.at(node, _PART_MESSAGE)
                elif method in {"match", "search", "fullmatch"}:
                    is_module = full_name(node.func, source.imports) == f"re.{method}"
                    asked, pattern = (
                        (rest[0] if rest else None, first)
                        if is_module
                        else (first, owner)
                    )
                    text = _text(pattern, constants)
                    if asked and text and _origin_name(asked, requests):
                        if _is_loose(text, is_whole=method == "fullmatch"):
                            yield source.at(node, _PART_MESSAGE)
            case ast.keyword(arg="allow_origin_regex", value=value):
                text = _text(value, constants)
                if text and _is_loose(text, is_whole=True):
                    yield source.at(value, _PART_MESSAGE)
        if isinstance(node, ast.Call) and _allows_all(node, source, constants):
            yield source.at(node, _REFLECT_MESSAGE)


class _Reflected(_Flow):
    is_host = True

    def source(self, node: ast.expr) -> _Taint:
        part, key = self.requests.read(node) or ("", None)
        return (
            frozenset({"origin"})
            if part == "headers" and (key or "").lower() == "origin"
            else _CLEAN
        )

    def given(self, function: Function) -> Iterator[str]:
        for one, default in _parameters(function):
            if one.arg == "origin" and "Header" in _names_in(
                one.annotation
            ) | _names_in(default):
                yield one.arg

    def header(self, name: str, value: ast.expr) -> None:
        if (
            name == "access-control-allow-origin"
            and self.taint(value)
            and self._has_credentials()
        ):
            self.report(value, _REFLECT_MESSAGE)

    def _has_credentials(self) -> bool:
        return any(
            name == "access-control-allow-credentials"
            and _text(value, self.constants) != "false"
            for node in own_nodes(self.function)
            for name, value in _headers(node)
        )


def _known_origin(source: Source) -> Iterator[Report]:
    yield from _partial_checks(source)
    if "access-control-allow-origin" in source.text.lower():
        yield from _Reflected(source).run()


# own-address

_LINK_MESSAGE = (
    "whoever sends the request writes its Host header, so this link can open their site with the token in it: "
    "take the address of your site from the settings"
)
_OPENS = re.compile(
    r"(?i)[?&/](?:token|code|otp|key|sig|signature|nonce|ticket|secret)="
    r"|/(?:reset|verify|confirm|magic|callback|invite|activate)"
)
_MAILS = frozenset(
    {"mail", "email", "mailer", "sms", "notify", "notification", "message", "invite"}
)


class _Links(_Flow):
    is_host = True

    def __init__(self, source: Source) -> None:
        super().__init__(source)
        self.told: set[tuple[Function, str]] = set()
        # The left side of a `+`, whose whole was looked at already.
        self.inner: set[int] = set()

    def source(self, node: ast.expr) -> _Taint:
        match node:
            case ast.Attribute(
                value=ast.Attribute(value=owner, attr="url"), attr="netloc" | "hostname"
            ):
                if self.requests.is_request(owner):
                    return frozenset({"url"})
        match self.requests.read(node):
            case "headers", str(key) if key.lower() in _HOST_HEADERS:
                return frozenset({key.lower()})
            case "host", None:
                return frozenset({"host"})
            case (
                "base_url" | "host_url" | "url_root" | "root_url" | "url_for" as part,
                _,
            ):
                return frozenset({part, _LINK})
        return _CLEAN

    def _taint(self, node: ast.expr) -> _Taint:
        match node:
            # `settings.url or request.base_url`: the settings come first.
            case ast.BoolOp(op=ast.Or(), values=[first, *_]) if not self.taint(first):
                return _CLEAN
            case _:
                return super()._taint(node)

    def given(self, function: Function) -> Iterator[str]:
        for one, default in _parameters(function):
            if one.arg in {"host", "x_forwarded_host"} and "Header" in _names_in(
                one.annotation
            ) | _names_in(default):
                yield one.arg

    def joined(self, pieces: list[str | _Taint]) -> _Taint:
        found = super().joined(pieces)
        at = self._host_at(pieces)
        return found if at is None else found | {_LINK}

    @staticmethod
    def _host_at(pieces: list[str | _Taint]) -> int | None:
        """Gives where the request's host stands in a link: right after `://`, or at its start."""
        before = ""
        for at, piece in enumerate(pieces):
            if isinstance(piece, str):
                before = piece
                continue
            if _LINK in piece or (piece and before.endswith(_LINK)):
                return at
            before = ""
        return None

    def sink(self, node: ast.AST) -> None:
        match node:
            case ast.Call(func=func, args=args) if last_name(func) == "urljoin":
                pieces = [piece for one in args for piece in self.pieces(one)]
            case (
                ast.JoinedStr()
                | ast.TemplateStr()
                | ast.BinOp()
                | ast.Call(func=ast.Attribute(attr="format"))
            ):
                if isinstance(node, ast.BinOp):
                    self.inner.add(id(node.left))
                if id(node) in self.inner:
                    return
                pieces = self.pieces(node)
            case ast.Call(func=func, args=args, keywords=keywords):
                if not _MAILS.isdisjoint(words(last_name(func) or "")):
                    for value in [*args, *(one.value for one in keywords)]:
                        if _LINK in (taint := self.taint(value)):
                            self._tell(value, taint)
                return
            case _:
                return
        known = self._known(pieces)
        at = self._host_at(known)
        if at is not None and any(map(self._opens, pieces[at + 1 :])):
            self._tell(node, self.joined(known[at:]))

    @staticmethod
    def _opens(piece: str | ast.expr) -> bool:
        if isinstance(piece, str):
            return _OPENS.search(piece) is not None
        name = last_name(piece) or ""
        return is_secret(name) or words(name)[-1] in {
            "code",
            "otp",
            "nonce",
            "signature",
        }

    def _tell(self, node: ast.expr, taint: _Taint) -> None:
        """Reports a link once, and not each text that it goes into."""
        names = {(self.function, name) for name in taint - {_LINK}}
        if not names <= self.told:
            self.told |= names
            self.report(node, _LINK_MESSAGE)


# redirect-target

_REDIRECT_MESSAGE = (
    "a link to our site can end on any other one: redirect to a path of our own, or parse the address and "
    'compare its host. A slash at the start proves nothing, because "//evil.example" has one too'
)
# What comes after these can't change the site.
_FIXED = re.compile(
    r"(?:https?:)?//[^/\\?#]+[/?#]|/[^/\\]|\.{1,2}/|[\w-]+[/?]|[?#]|(?:mailto|tel):"
)
_REDIRECTS = frozenset({
    "RedirectResponse", "HttpResponseRedirect", "HttpResponsePermanentRedirect", "HTTPFound", "HTTPSeeOther",
    "HTTPMovedPermanently", "HTTPTemporaryRedirect", "HTTPPermanentRedirect",
})  # fmt: skip


class _Redirects(_Flow):
    # Pydantic checks that these are links, and not whose.
    texts = frozenset({"str", "HttpUrl", "AnyUrl", "AnyHttpUrl"})

    def joined(self, pieces: list[str | _Taint]) -> _Taint:
        if not pieces:
            return _CLEAN
        if isinstance(pieces[0], str) and _FIXED.match(pieces[0]):
            return _CLEAN
        # `f"{settings.site}/{path}"`: the first value picks the site.
        return next((one for one in pieces if not isinstance(one, str)), _CLEAN)

    def sink(self, node: ast.AST) -> None:
        if isinstance(node, ast.Call) and self._is_redirect(node.func):
            self._target(_argument(node, 0, "url", "location", "redirect_to", "to"))

    def _is_redirect(self, function: ast.expr) -> bool:
        name = last_name(function)
        return name in _REDIRECTS or (
            name == "redirect"
            and (
                full_name(function, self.file.imports) is not None
                or (
                    isinstance(function, ast.Attribute)
                    and last_name(function.value) == "self"
                )
            )
        )

    def header(self, name: str, value: ast.expr) -> None:
        if name == "location":
            self._target(value)

    def _target(self, value: ast.expr | None) -> None:
        if value and self.taint(value):
            self.report(value, _REDIRECT_MESSAGE)


# server-html

_HTML_MESSAGE = (
    "a value in the page's own text is read as HTML, so a name with a <script> in it runs in the visitor's browser: "
    "render a template that escapes, or pass each value through html.escape()"
)
_HAS_TAG = re.compile(r"<[a-zA-Z!/]")
# They hold what the program wrote, and not what a user did.
_OWN_DATA = frozenset(
    {"self", "cls", "settings", "config", "conf", "env", "app", "constants"}
)
_NO_TEXT = frozenset({
    "id", "count", "total", "size", "length", "len", "index", "number", "year", "month", "day", "width", "height",
    "port", "version", "status", "price", "amount", "nonce", "uuid",
})  # fmt: skip
_MARKUP = frozenset({"html", "markup", "css", "svg"})


class _Html(_Flow):
    def source(self, node: ast.expr) -> _Taint:
        if found := super().source(node):
            return found
        match node:
            # What someone wrote into the database: `user.name` and `row["title"]`.
            case (
                ast.Attribute(value=ast.Name(id=owner))
                | ast.Subscript(
                    value=ast.Name(id=owner), slice=ast.Constant(value=str())
                )
            ):
                name = last_name(node) or ""
                is_own = (
                    owner in _OWN_DATA
                    or owner in self.file.imports
                    or owner.isupper()
                    or name.isupper()
                )
                if (
                    not is_own
                    and words(name)[-1] not in _NO_TEXT
                    and _MARKUP.isdisjoint(words(name))
                    and not self.requests.is_request(ast.Name(owner))
                ):
                    return frozenset({f"{owner}.{name}"})
        return _CLEAN

    def joined(self, pieces: list[str | _Taint]) -> _Taint:
        found = super().joined(pieces)
        has_tag = any(isinstance(one, str) and _HAS_TAG.search(one) for one in pieces)
        return found | {_TAG} if found and has_tag else found

    def sink(self, node: ast.AST) -> None:
        if not isinstance(node, ast.Call):
            return
        name = last_name(node.func)
        body = _argument(node, 0, "content", "text", "body")
        kind = _argument(node, 9, "media_type", "content_type", "mimetype")
        is_html = "text/html" in (_text(kind, self.constants) or "")
        if name == "HTMLResponse" or (name in {"Response", "HttpResponse"} and is_html):
            self._page(node, self.taint(body))
        # Django and Flask answer with HTML when nobody says what it is.
        elif (
            name == "HttpResponse" or (name == "make_response" and self._is_flask())
        ) and kind is None:
            self._page(node, self.taint(body), needs_tag=True)

    def returned(self, value: ast.expr) -> None:
        routes = list(_routes(self.function))
        if isinstance(value, ast.Tuple) and value.elts:
            value = value.elts[0]
        if isinstance(value, ast.Call) and last_name(value.func) not in {
            "format",
            "join",
        }:
            return
        if any(
            "HTMLResponse" in _names_in(_argument(one, 9, "response_class"))
            for one in routes
        ):
            self._page(value, self.taint(value))
        elif routes and self._is_flask():
            self._page(value, self.taint(value), needs_tag=True)

    def _is_flask(self) -> bool:
        return any(
            name.startswith(("flask.", "quart.")) for name in self.file.imports.values()
        )

    def _page(self, node: ast.expr, taint: _Taint, *, needs_tag: bool = False) -> None:
        if taint - {_TAG} and (_TAG in taint or not needs_tag):
            self.report(node, _HTML_MESSAGE)


# session-cookie

_COOKIE_MESSAGE = (
    "whoever has this cookie is signed in, and a script, the network or another site can reach it: "
    "add {}"
)


def _session_cookie(source: Source) -> Iterator[Report]:
    constants = _constants(source.tree)
    # Starlette sends `SameSite=lax` when nobody says anything. The others send nothing.
    has_default = not any(
        name.partition(".")[0] in {"flask", "quart", "django", "werkzeug", "aiohttp"}
        for name in source.imports.values()
    )
    for scope in scopes(source.tree):
        local: dict[str, ast.expr] = {}
        for node in own_nodes(scope):
            match node:
                case ast.Assign(targets=targets, value=value):
                    for target in targets:
                        if isinstance(target, ast.Name):
                            local[target.id] = value
                case ast.AnnAssign(target=ast.Name(id=name), value=ast.expr() as value):
                    local[name] = value
        for node in own_nodes(scope):
            for header, value in _headers(node):
                if header == "set-cookie":
                    # The text can stand on a line of its own.
                    whole = value
                    if isinstance(value, ast.Name):
                        whole = local.get(value.id, value)
                    text = _written(whole, constants)
                    if missing := _missing_in_text(text):
                        yield source.at(
                            value, _COOKIE_MESSAGE.format(", ".join(missing))
                        )
            match node:
                case ast.Call(
                    func=ast.Attribute(attr="set_cookie" | "set_signed_cookie")
                ):
                    flags = _flags(node, constants | local)
                    key = _argument(node, 0, "key", "name")
                    name = (
                        _text(key, constants) or (last_name(key) if key else None) or ""
                    )
                    if (
                        flags is None
                        or not signs_in(name)
                        or _is_taken_away(node, flags)
                    ):
                        continue
                    missing = [
                        f"{flag}=True"
                        for flag in ("httponly", "secure")
                        if _is_off(flags.get(flag))
                    ]
                    if _is_off(
                        flags.get(
                            "samesite",
                            ast.Constant(value="lax" if has_default else None),
                        )
                    ):
                        missing.append('samesite="lax"')
                    if missing:
                        yield source.at(
                            node, _COOKIE_MESSAGE.format(", ".join(missing))
                        )
                case ast.Call() if last_name(node.func) == "SessionMiddleware" or (
                    last_name(node.func) in {"add_middleware", "Middleware"}
                    and bool(node.args)
                    and last_name(node.args[0]) == "SessionMiddleware"
                ):
                    flags = _flags(node, constants | local)
                    if flags is None:
                        continue
                    missing = []
                    if _is_off(flags.get("https_only")):
                        missing.append("https_only=True")
                    if _is_off(flags.get("same_site", ast.Constant(value="lax"))):
                        missing.append('same_site="lax"')
                    if missing:
                        yield source.at(
                            node, _COOKIE_MESSAGE.format(", ".join(missing))
                        )


def _missing_in_text(text: str) -> list[str]:
    """Reads `session=?; HttpOnly; Secure`, where `?` stands for a value."""
    first, *flags = [part.strip() for part in text.split(";")]
    flags = [flag.lower() for flag in flags]
    name, _, value = first.partition("=")
    # A value can hold more of them, and a cookie that ends at once is taken away.
    if (
        not value
        or not signs_in(name)
        or any(
            flag.startswith("?") or flag == "max-age=0" or "1970" in flag
            for flag in flags
        )
    ):
        return []
    return [
        flag
        for flag in ("HttpOnly", "Secure", "SameSite=Lax")
        if not any(one.startswith(flag.lower().partition("=")[0]) for one in flags)
    ]


def _flags(node: ast.Call, known: dict[str, ast.expr]) -> dict[str, ast.expr] | None:
    """Gives the named arguments of a call, also those of a dict of this file, or None when some can't be seen."""
    found: dict[str, ast.expr] = {}
    for one in node.keywords:
        if one.arg:
            found[one.arg] = one.value
            continue
        options = (
            known.get(one.value.id) if isinstance(one.value, ast.Name) else one.value
        )
        match options:
            case ast.Dict(keys=keys, values=values) if all(
                isinstance(key, ast.Constant) for key in keys
            ):
                found |= {
                    ast.literal_eval(key): value
                    for key, value in zip(keys, values, strict=True)
                    if key
                }
            case ast.Call(func=ast.Name(id="dict"), args=[], keywords=keywords) if all(
                key.arg for key in keywords
            ):
                found |= {key.arg: key.value for key in keywords if key.arg}
            case _:
                return None
    return found


def _is_off(value: ast.expr | None) -> bool:
    """Says whether a protection is missing or off. One that the program works out is on."""
    return value is None or (isinstance(value, ast.Constant) and not value.value)


def _is_taken_away(node: ast.Call, flags: dict[str, ast.expr]) -> bool:
    value = _argument(node, 1, "value")
    # `set_cookie(name, "done")` holds a mark, and nobody's session.
    is_mark = isinstance(value, ast.Constant) and isinstance(
        _argument(node, 0, "key", "name"), ast.Name
    )
    ends = [flags[name] for name in ("max_age", "expires") if name in flags]
    return is_mark or any(
        isinstance(one, ast.Constant) and one.value in {"", 0} for one in [value, *ends]
    )


# shared-cache

_CACHE_MESSAGE = (
    "a shared cache keeps this answer, which was made for one visitor, and gives it to the next one: "
    "send Cache-Control: private, no-store"
)
_CDN_HEADERS = frozenset(
    {"cdn-cache-control", "cloudflare-cdn-cache-control", "surrogate-control"}
)
_SHARED = re.compile(r"\bpublic\b|\bs-maxage=(?!0\b)", re.I)
_KEPT = re.compile(r"\bpublic\b|\b(?:s-maxage|max-age)=(?!0\b)", re.I)
_PRIVATE = re.compile(r"\b(?:private|no-store)\b", re.I)
_SIGN_IN_HEADERS = frozenset({"cookie", "authorization"})
# A cache looks at the address alone, unless `Vary` names one of these.
_VARYING_HEADERS = frozenset(
    {
        "authorization",
        "cookie",
        "x-forwarded-host",
        "x-forwarded-proto",
        "x-forwarded-scheme",
    }
)
_VISITOR_PARTS = frozenset(
    {"cookies", "COOKIES", "session", "user", "auth", "authorization", "get_cookie"}
)
_PEOPLE = frozenset(
    {"user", "auth", "token", "principal", "identity", "account", "session"}
)


def _reads_visitor(node: ast.AST, source: Source, requests: _Requests) -> bool:
    """Says whether this reads who the visitor is: a cookie, a token or the session."""
    if isinstance(node, ast.Name):
        return source.imports.get(node.id, "") in {
            "flask.session",
            "quart.session",
            "flask_login.current_user",
        }
    match requests.read(node):
        case "headers", str(key):
            return key.lower() in _SIGN_IN_HEADERS
        case part, _:
            return part in _VISITOR_PARTS
        case _:
            return False


def _reads_proxied(node: ast.AST, requests: _Requests) -> bool:
    """Says whether this reads how a proxy was reached, which it writes into the answer's own links."""
    match requests.read(node):
        case "headers", str(key):
            return key.lower() in _VARYING_HEADERS - _SIGN_IN_HEADERS
        case _:
            return False


def _visitor_params(function: Function) -> set[str]:
    """Gives parameter names that hold the visitor: a cookie, or what `Depends(current_user)` gives."""
    found: set[str] = set()
    for one, default in _parameters(function):
        # FastAPI's own name for `Annotated[User, Depends(current_user)]`: `user: CurrentUser`.
        if any(
            "current" in words(name) and not _PEOPLE.isdisjoint(words(name))
            for name in _names_in(one.annotation)
        ):
            found.add(one.arg)
            continue
        for node in [
            *ast.walk(one.annotation or ast.Constant(None)),
            *ast.walk(default or ast.Constant(None)),
        ]:
            match node:
                case ast.Call(func=func, args=args):
                    name = last_name(func)
                    if name in {"Cookie", "Security"}:
                        found.add(one.arg)
                        break
                    # `Depends(get_session)` mostly opens the database.
                    asked = {
                        word for arg in args for word in words(last_name(arg) or "")
                    }
                    if name == "Depends" and asked & (_PEOPLE - {"session"}):
                        found.add(one.arg)
                        break
    return found


def _takes_visitor(function: Function) -> bool:
    """Says whether a parameter is the visitor: a cookie, or what `Depends(current_user)` gives."""
    return bool(_visitor_params(function))


def _is_visitor_expr(node: ast.expr, reads: set[int], held: set[str]) -> bool:
    return id(node) in reads or (isinstance(node, ast.Name) and node.id in held)


def _strangers(test: ast.expr, reads: set[int], held: set[str]) -> tuple[bool, bool]:
    """Says whether nobody is signed in when a test holds, and when it doesn't."""
    match test:
        case ast.UnaryOp(op=ast.Not(), operand=operand):
            yes, no = _strangers(operand, reads, held)
            return no, yes
        case ast.BoolOp(op=op, values=values):
            yes, no = zip(
                *(_strangers(one, reads, held) for one in values), strict=True
            )
            # An `and` that holds and an `or` that doesn't settle every part. The other way, one part is enough.
            return (
                (any(yes), all(no)) if isinstance(op, ast.And) else (all(yes), any(no))
            )
        case ast.Compare(left=left, ops=[op], comparators=[right]):
            is_absence = any(
                _is_visitor_expr(one, reads, held)
                and isinstance(other, ast.Constant)
                and not other.value
                for one, other in ((left, right), (right, left))
            )
            return (
                is_absence and isinstance(op, ast.Is | ast.Eq),
                is_absence and isinstance(op, ast.IsNot | ast.NotEq),
            )
        case ast.Call(func=ast.Name(id="bool"), args=[arg]):
            return False, _is_visitor_expr(arg, reads, held)
        case _:
            return False, _is_visitor_expr(test, reads, held)


def _shared_cache(source: Source) -> Iterator[Report]:
    constants = _constants(source.tree)
    requests = _Requests(source)
    for scope in scopes(source.tree):
        if isinstance(scope, ast.Module):
            continue
        requests.enter(scope)
        nodes = list(own_nodes(scope))
        sets = [(name, value) for node in nodes for name, value in _headers(node)]
        sets_cookie = any(
            isinstance(node, ast.Call) and last_name(node.func) == "set_cookie"
            for node in nodes
        )
        # `if scheme == "http": return redirect(...)` leaves, and what follows is the same for all.
        asked = {
            id(one)
            for node in nodes
            if isinstance(node, ast.If | ast.IfExp)
            for one in ast.walk(node.test)
        }
        reads = {
            id(node)
            for node in nodes
            if _reads_visitor(node, source, requests)
            or (id(node) not in asked and _reads_proxied(node, requests))
        }
        visitor_params = _visitor_params(scope)
        if not (reads or sets_cookie or visitor_params):
            continue
        if any(
            name == "vary" and _names_visitor(_text(value, constants))
            for name, value in sets
        ):
            continue
        held = set(visitor_params)
        for node in nodes:
            match node:
                case ast.Assign(targets=targets, value=value) if any(
                    id(one) in reads for one in ast.walk(value)
                ):
                    held.update(
                        target.id for target in targets if isinstance(target, ast.Name)
                    )
                case ast.AnnAssign(
                    target=ast.Name(id=name), value=ast.expr() as value
                ) if any(id(one) in reads for one in ast.walk(value)):
                    held.add(name)
        for_strangers: set[int] = set()
        conditional: set[int] = set()
        for branch in nodes:
            if isinstance(branch, ast.If | ast.Match | ast.IfExp):
                conditional.update(id(one) for one in ast.walk(branch))
            match branch:
                case ast.If(test=test, body=body, orelse=orelse):
                    for is_for, block in zip(
                        _strangers(test, reads, held), (body, orelse), strict=True
                    ):
                        if is_for:
                            for_strangers.update(
                                id(one) for stmt in block for one in ast.walk(stmt)
                            )
                case ast.IfExp(test=test, body=body, orelse=orelse):
                    for is_for, value in zip(
                        _strangers(test, reads, held), (body, orelse), strict=True
                    ):
                        if is_for:
                            for_strangers.update(id(one) for one in ast.walk(value))
                case ast.Match(subject=subject, cases=cases) if _is_visitor_expr(
                    subject, reads, held
                ):
                    for case in cases:
                        if case.guard is None and (
                            (
                                isinstance(case.pattern, ast.MatchSingleton)
                                and case.pattern.value is None
                            )
                            or (
                                isinstance(case.pattern, ast.MatchValue)
                                and isinstance(case.pattern.value, ast.Constant)
                                and not case.pattern.value.value
                            )
                        ):
                            for_strangers.update(
                                id(one) for stmt in case.body for one in ast.walk(stmt)
                            )
        kept = [
            (name, value, _written(value, constants))
            for name, value in sets
            if id(value) not in for_strangers
        ]
        for at, (name, value, text) in enumerate(kept):
            pattern = (
                _KEPT
                if name in _CDN_HEADERS
                else _SHARED
                if name == "cache-control"
                else None
            )
            if pattern is None or not pattern.search(text):
                continue
            is_replaced = any(
                later == name
                and id(later_value) not in conditional
                and _PRIVATE.search(later_text)
                for later, later_value, later_text in kept[at + 1 :]
            )
            if not is_replaced and not _is_for_strangers(scope, value, reads, held):
                yield source.at(value, _CACHE_MESSAGE)


def _names_visitor(vary: str | None) -> bool:
    return vary is None or not (_VARYING_HEADERS | {"*"}).isdisjoint(
        re.split(r"[\s,]+", vary.lower())
    )


def _written(value: ast.expr, constants: dict[str, ast.expr]) -> str:
    """Gives what is written of a text: `s-maxage=?` for `f"s-maxage={ttl}"`."""
    if isinstance(value, ast.JoinedStr | ast.TemplateStr):
        return "".join(_written(one, constants) for one in value.values)
    if isinstance(value, ast.FormattedValue | ast.Interpolation):
        return _written(value.value, constants)
    # A text of a thousand parts is as many pairs, each in the left side of the next.
    parts: list[ast.expr] = []
    while isinstance(value, ast.BinOp):
        parts.append(value.right)
        value = value.left
    if parts:
        return "".join(_written(one, constants) for one in [value, *reversed(parts)])
    return _text(value, constants) or "?"


def _is_for_strangers(
    function: Function, value: ast.expr, reads: set[int], held: set[str]
) -> bool:
    """Says whether everyone who is signed in has left before this line: `if session: return page(session)`."""
    for node in own_nodes(function):
        if (
            not isinstance(node, ast.If)
            or node.lineno > value.lineno
            or not isinstance(node.body[-1], ast.Return)
        ):
            continue
        if _strangers(node.test, reads, held)[1]:
            return True
    return False


# websocket-origin

_SOCKET_MESSAGE = (
    "any web page can open this socket with the visitor's cookie, because CORS doesn't cover WebSockets: "
    'compare websocket.headers.get("origin") with your own list before accept()'
)


def _websocket_origin(source: Source) -> Iterator[Report]:
    requests = _Requests(source)
    all_functions = [
        one for one in scopes(source.tree) if not isinstance(one, ast.Module)
    ]
    functions = {one.name: one for one in all_functions}
    # A middleware of this file reads the header for every socket.
    if any(
        isinstance(node, ast.ClassDef)
        and "Middleware" in node.name
        and _reads_origin(node, functions)
        for node in every_node(source.tree)
    ):
        return
    for function in all_functions:
        requests.enter(function)
        nodes = list(own_nodes(function))
        accepts = [
            node
            for node in nodes
            if isinstance(node, ast.Call)
            and isinstance(node.func, ast.Attribute)
            and node.func.attr == "accept"
            and requests.is_request(node.func.value)
        ]
        if not accepts or _reads_origin(function, functions):
            continue
        if _takes_visitor(function) or any(
            _reads_visitor(node, source, requests) for node in nodes
        ):
            yield source.at(accepts[0], _SOCKET_MESSAGE)


def _reads_origin(node: ast.AST, functions: dict[str, Function]) -> bool:
    """Says whether something asks where the page came from, and can say no."""
    asked: list[ast.expr] = []
    for one in ast.walk(node):
        match one:
            case ast.Call(
                func=ast.Attribute(value=owner, attr="startswith" | "endswith")
            ) if _names_origin(owner):
                return True
            case ast.Call(func=func, args=args):
                name = last_name(func) or ""
                called = functions.get(name)
                if called and _is_always_yes(called):
                    asked.extend(args)
                elif "origin" in words(name) or (
                    called and called is not node and _names_origin(called)
                ):
                    return True
            case ast.Compare():
                if _names_origin(one) and not _asks_if_there(one):
                    return True
            case ast.Name(id=name) if name in functions and "origin" in words(name):
                return not _is_always_yes(functions[name])
            case ast.Name(id=name) if "check" in words(name) and "origin" in words(
                name
            ):
                return True
    held = {
        target.id
        for one in ast.walk(node)
        if isinstance(one, ast.Assign) and _names_origin(one.value)
        for target in one.targets
        if isinstance(target, ast.Name)
    }
    return any(
        isinstance(one, ast.Compare)
        and held & _names_in(one)
        and not _asks_if_there(one)
        for one in ast.walk(node)
    )


def _asks_if_there(test: ast.Compare) -> bool:
    """Says whether this only asks if there is a value: `origin is None` and `origin == ""`."""
    return any(
        isinstance(one, ast.Constant) and not one.value
        for one in (test.left, *test.comparators)
    )


def _names_origin(node: ast.AST) -> bool:
    return any(
        (isinstance(one, ast.Constant) and str(one.value).lower() == "origin")
        or last_name(one) == "origin"
        for one in ast.walk(node)
    )


def _is_always_yes(function: Function) -> bool:
    match function.body[-1]:
        case ast.Return(value=ast.Constant(value=True)):
            return not any(
                isinstance(node, ast.Return) and node is not function.body[-1]
                for node in own_nodes(function)
            )
        case _:
            return False


RULES: tuple[Rule, ...] = (
    _rule(
        "bounded-read",
        "a request's body or unpacked data that is read with no limit",
        _bounded_read,
        re.compile(
            r"ecompress|GzipFile|BZ2File|LZMAFile|ZstdFile|(?:gzip|bz2|lzma|zstd)\.open|\.body\(|UploadFile"
        ),
    ),
    _rule(
        "code-from-input",
        "a module, a template or code that a request picks",
        lambda source: _Code(source).run(),
        re.compile(
            r"import_module|__import__|from_string|Template\(|template_string|run_|spec_from|eval|exec|compile"
        ),
    ),
    _rule(
        "error-text",
        "the text of an internal error in an answer",
        _error_text,
        re.compile(
            r"\b5\d\d\b|HTTP_5|ServerError|debug\s*=\s*True|"
            + "|".join(sorted(_SERVER_ERRORS))
        ),
    ),
    _rule(
        "known-origin",
        "a check of an origin that another site passes",
        _known_origin,
        re.compile(r"(?i)origin|referr?er|host|netloc|domain|cors"),
    ),
    _rule(
        "own-address",
        "a link that starts with the request's Host header",
        lambda source: _Links(source).run(),
        re.compile(r"(?i)host|netloc|base_url|url_root|root_url|url_for"),
    ),
    _rule(
        "redirect-target",
        "a redirect to an address that a request picks",
        lambda source: _Redirects(source).run(),
        re.compile(r"[Rr]edirect|[Ll]ocation|HTTPFound|HTTPSeeOther|HTTPMoved"),
    ),
    _rule(
        "server-html",
        "a value in a page's HTML that nothing escapes",
        lambda source: _Html(source).run(),
        re.compile(r"HTMLResponse|HttpResponse|text/html|flask|quart"),
    ),
    _rule(
        "session-cookie",
        "a session cookie without its protections",
        _session_cookie,
        re.compile(r"(?i)set[-_](?:signed_)?cookie|SessionMiddleware"),
    ),
    _rule(
        "shared-cache",
        "an answer for one visitor that a shared cache keeps",
        _shared_cache,
        re.compile(r"(?i)cache-control|surrogate-control"),
    ),
    _rule(
        "websocket-origin",
        "a WebSocket with a visitor's cookie that any page can open",
        _websocket_origin,
        re.compile(r"\.accept\("),
    ),
)
