"""Reports a token, a password or a one-time code that is made with `random`.

It follows a number of `random` through the variables of a function, and through a function of the same
file that only returns one, to a name that nobody may guess. One item that is picked from a list,
`token = random.choice(tokens)`, is no new secret, and is left out.
"""

import ast
from collections.abc import Iterator
from dataclasses import dataclass, field

from coding_kit.names import ends_in
from coding_kit.scope import Scope, full_name, last_name, own_nodes, scopes
from coding_kit.source import Report, Rule, Source

_MESSAGE = (
    "whoever sees a few numbers of random can work out the next ones: "
    "take secrets.token_urlsafe(), or secrets.choice() for each character"
)
_UNGUESSABLE = frozenset({
    "token", "accesstoken", "refreshtoken", "sessiontoken", "secret", "clientsecret", "password", "passwd",
    "passphrase", "passcode", "apikey", "secretkey", "signingkey", "encryptionkey", "privatekey", "accesskey", "otp",
    "nonce", "csrf", "sessionid", "sessionkey", "resetcode", "invitecode", "verificationcode",
})  # fmt: skip
_GENERATOR = "random.Random"
_PICKS = frozenset({"choice", "choices", "sample"})
_NUMBERS = frozenset({
    "random", "randint", "randrange", "getrandbits", "randbytes", "uniform", "triangular", "betavariate",
    "expovariate", "gammavariate", "gauss", "lognormvariate", "normalvariate", "paretovariate", "weibullvariate",
    "vonmisesvariate", "binomialvariate",
})  # fmt: skip
# They give back what they get, in another form.
_BUILTINS = frozenset({
    "str", "hex", "oct", "bin", "int", "format", "repr", "bytes", "bytearray", "chr", "map", "list", "tuple", "sorted",
    "reversed", "abs", "round",
})  # fmt: skip
_MODULES = ("base64.", "hashlib.", "binascii.", "uuid.UUID")
# They answer something about a text, and give none of it back.
_ANSWERS = frozenset({"count", "endswith", "find", "index", "startswith", "bit_length"})


@dataclass(frozen=True, slots=True)
class _Drawn:
    """What comes from `random`: a new value, or one item that was picked from others."""

    call: ast.Call
    is_new: bool


@dataclass(slots=True)
class _Names:
    """What the names of a scope hold so far."""

    imports: dict[str, str]
    # The functions of the file that return a new value.
    makers: frozenset[str] = frozenset()
    generators: set[str] = field(default_factory=set)
    values: dict[str, _Drawn] = field(default_factory=dict)

    def drawn(self, node: ast.AST | None) -> _Drawn | None:
        """Says whether an expression has a value of `random` in it."""
        match node:
            case ast.Name(id=name):
                return self.values.get(name)
            case ast.Call():
                return self._call(node)
            case ast.BinOp(left=left, right=right):
                return _new(self._any([left, right]))
            case ast.JoinedStr(values=values) | ast.TemplateStr(values=values):
                return _new(self._any(values))
            case ast.IfExp(body=body, orelse=other):
                return self._any([body, other])
            case ast.Subscript(value=value, slice=index):
                if found := self.drawn(value):
                    return found
                at = self.drawn(index)
                return at and _Drawn(at.call, is_new=False)
            case (
                ast.ListComp(elt=value)
                | ast.GeneratorExp(elt=value)
                | ast.SetComp(elt=value)
            ):
                return self.drawn(value)
            case (
                ast.List(elts=values)
                | ast.Tuple(elts=values)
                | ast.BoolOp(values=values)
            ):
                return self._any(values)
            case (
                ast.Await(value=value)
                | ast.Attribute(value=value, attr="hex")
                | ast.FormattedValue(value=value)
                | ast.Interpolation(value=value)
                | ast.NamedExpr(value=value)
                | ast.Starred(value=value)
                | ast.Lambda(body=value)
            ):
                return self.drawn(value)
            case _:
                return None

    def is_generator(self, node: ast.AST) -> bool:
        """Says whether this is `random.Random(...)`, or a name that holds one."""
        if isinstance(node, ast.Call):
            return full_name(node.func, self.imports) == _GENERATOR
        return last_name(node) in self.generators

    def _any(self, nodes: list[ast.expr]) -> _Drawn | None:
        found = [one for one in map(self.drawn, nodes) if one]
        return next((one for one in found if one.is_new), found[0] if found else None)

    def _call(self, node: ast.Call) -> _Drawn | None:
        given = [*node.args, *(keyword.value for keyword in node.keywords)]
        name = full_name(node.func, self.imports)
        if name:
            module, _, method = name.rpartition(".")
            if module == "random":
                return _draw(node, method)
            if name.startswith(_MODULES):
                return _new(self._any(given))
        match node.func:
            case ast.Attribute(value=owner, attr=method):
                if self.is_generator(owner):
                    return _draw(node, method)
                if method in {"join", "format"}:
                    return _new(self._any(given))
                if (
                    method in self.makers
                    and isinstance(owner, ast.Name)
                    and owner.id in {"self", "cls"}
                ):
                    return _Drawn(node, is_new=True)
                if (
                    found := None
                    if method in _ANSWERS or method.startswith("is")
                    else self.drawn(owner)
                ):
                    return found
            case ast.Name(id=function):
                if function in self.makers:
                    return _Drawn(node, is_new=True)
                if function in _BUILTINS:
                    return self._any(node.args)
        # `field(default_factory=lambda: ...)`
        return self._any(
            [
                keyword.value
                for keyword in node.keywords
                if keyword.arg == "default_factory"
            ]
        )


def _new(found: _Drawn | None) -> _Drawn | None:
    """Several items in one text are a new value: `"".join(random.choices(letters, k=8))`."""
    return found and _Drawn(found.call, is_new=True)


def _draw(node: ast.Call, method: str) -> _Drawn | None:
    if method not in _PICKS | _NUMBERS:
        return None
    return _Drawn(node, is_new=method in _NUMBERS)


def _given(
    node: ast.AST, scope: Scope
) -> Iterator[tuple[ast.AST | str | None, ast.AST | None]]:
    """Gives each name that a node gives a value to, with the value."""
    match node:
        case ast.Assign(targets=targets, value=value):
            yield from ((target, value) for target in targets)
        case (
            ast.AnnAssign(target=target, value=value)
            | ast.NamedExpr(target=target, value=value)
        ):
            yield target, value
        case ast.Call(keywords=keywords):
            yield from ((keyword.arg, keyword.value) for keyword in keywords)
        case ast.Dict(keys=keys, values=values):
            for key, given in zip(keys, values, strict=True):
                if isinstance(key, ast.Constant) and isinstance(key.value, str):
                    yield key.value, given
        case ast.Return(value=value) if not isinstance(scope, ast.Module):
            yield scope.name, value


def _follow(scope: Scope, names: _Names) -> Iterator[tuple[str, _Drawn]]:
    """Gives each name in a scope that gets a new value of `random`, and notes what the variables hold."""
    for node in own_nodes(scope):
        match node:
            case ast.AugAssign(target=target, value=value):
                # `token += random.choice(letters)`
                if (name := last_name(target)) and (found := _new(names.drawn(value))):
                    yield name, found
                    names.values[name] = found
            case ast.Call(
                func=ast.Attribute(value=ast.Name(id=name), attr="append" | "extend"),
                args=[value],
            ):
                if found := names.drawn(value):
                    names.values[name] = found
        for target, value in _given(node, scope):
            found = names.drawn(value)
            name = (
                target
                if isinstance(target, str)
                else last_name(target)
                if isinstance(target, ast.AST)
                else None
            )
            if name and found and found.is_new:
                yield name, found
            if isinstance(target, ast.Name | ast.Attribute) and name:
                if value and names.is_generator(value):
                    names.generators.add(name)
                if found:
                    names.values[name] = found
                else:
                    names.values.pop(name, None)


def _is_unguessable(name: str) -> bool:
    return ends_in(name, _UNGUESSABLE)


def _module_generators(tree: ast.Module, imports: dict[str, str]) -> set[str]:
    """Gives module-level names bound to `random.Random(...)`."""
    probe = _Names(imports)
    for node in own_nodes(tree):
        for target, value in _given(node, tree):
            if (
                isinstance(target, ast.Name | ast.Attribute)
                and (name := last_name(target))
                and value
                and probe.is_generator(value)
            ):
                probe.generators.add(name)
    return probe.generators


def _makers(
    tree: ast.Module, imports: dict[str, str], generators: set[str]
) -> frozenset[str]:
    """Gives the functions that return a new value under a name of no secret, `random_string`."""
    return frozenset(
        scope.name
        for scope in scopes(tree)
        if not isinstance(scope, ast.Module)
        and not _is_unguessable(scope.name)
        and any(
            name == scope.name
            for name, _ in _follow(scope, _Names(imports, generators=set(generators)))
        )
    )


def _check(source: Source) -> Iterator[Report]:
    if source.is_test or not any(
        name.partition(".")[0] == "random" for name in source.imports.values()
    ):
        return
    generators = _module_generators(source.tree, source.imports)
    module = _Names(
        source.imports,
        _makers(source.tree, source.imports, generators),
        set(generators),
    )
    for scope in scopes(source.tree):
        # The module comes first, and a function sees what it holds.
        names = module
        if not isinstance(scope, ast.Module):
            names = _Names(
                module.imports,
                module.makers,
                set(module.generators),
                dict(module.values),
            )
        for name, found in _follow(scope, names):
            if _is_unguessable(name):
                yield source.at(found.call, _MESSAGE)


RULE = Rule("guessable-token", "a token or a password that is made with random", _check)
