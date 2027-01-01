"""The rules about processes, files, tests and speed."""

import ast
import ipaddress
import re
from collections import Counter
from collections.abc import Iterator
from dataclasses import dataclass
from pathlib import PurePath

from coding_kit.names import is_personal, words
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

type Values = dict[str, ast.expr]


def _values(scope: Scope) -> Values:
    """Gives what each variable of a scope holds, without the ones that get more than one value."""
    nodes = list(own_nodes(scope))
    times = Counter(
        node.id
        for node in nodes
        if isinstance(node, ast.Name) and isinstance(node.ctx, ast.Store)
    )
    found: Values = {}
    for node in nodes:
        match node:
            case (
                ast.Assign(targets=[ast.Name(id=name)], value=value)
                | ast.AnnAssign(target=ast.Name(id=name), value=ast.expr() as value)
                | ast.withitem(context_expr=value, optional_vars=ast.Name(id=name))
            ) if times[name] == 1:
                found[name] = value
    return found


def _parameters(function: Function) -> set[str]:
    return {node.arg for node in ast.walk(function.args) if isinstance(node, ast.arg)}


def _calls(source: Source) -> Iterator[tuple[ast.Call, Values]]:
    """Gives each call of a file, with what the variables hold that it can see."""
    module = _values(source.tree)
    for scope in scopes(source.tree):
        values = module
        if not isinstance(scope, ast.Module):
            stored = {
                node.id
                for node in own_nodes(scope)
                if isinstance(node, ast.Name) and isinstance(node.ctx, ast.Store)
            }
            hidden = stored | _parameters(scope)
            seen = {name: value for name, value in module.items() if name not in hidden}
            values = seen | _values(scope)
        for node in own_nodes(scope):
            if isinstance(node, ast.Call):
                yield node, values


def _argument(call: ast.Call, at: int, *names: str) -> ast.expr | None:
    """Gives an argument by its place or by its name."""
    if at < len(call.args):
        return call.args[at]
    return next((given.value for given in call.keywords if given.arg in names), None)


def _held(node: ast.expr | None, values: Values) -> ast.expr | None:
    """Gives what a variable holds, or the expression itself."""
    return values.get(node.id, node) if isinstance(node, ast.Name) else node


# ---- failable-tests

# A call with one of these words in its name checks something: `assert_called_once`, `raise_for_status`, `check_user`.
_CHECKS = frozenset({
    "assert", "asserts", "assertion", "benchmark", "check", "checks", "compare", "ensure", "expect", "expects", "fail",
    "fails", "importorskip", "must", "raise", "raises", "should", "skip", "validate", "verify", "warns", "xfail",
})  # fmt: skip
# Another file whose functions check for the tests: `from tests.helpers import run_case`.
_HELPERS = frozenset({"conftest", "harness", "helper", "helpers", "test", "testing", "tests"})  # fmt: skip
# What can raise. A test with one of these shows at least that it doesn't.
_RUNS = (
    ast.Attribute, ast.AsyncWith, ast.Await, ast.BinOp, ast.Call, ast.ClassDef, ast.Import, ast.ImportFrom,
    ast.Subscript, ast.With,
)  # fmt: skip


def _is_check_name(name: str) -> bool:
    """Says whether a function with this name checks something. `checkout()` doesn't."""
    if name.startswith(("wait_for", "wait_until")):
        return name != "wait_for_timeout"
    parts = words(name)
    return parts[0] == "test" or not _CHECKS.isdisjoint(parts)


def _is_constant(node: ast.expr) -> bool:
    return isinstance(node, ast.Constant) or (
        isinstance(node, ast.UnaryOp) and isinstance(node.operand, ast.Constant)
    )


def _is_named_constant(node: ast.expr) -> bool:
    """Says whether this is `PORT` or `config.PORT`. `Status.PAID` is an enum's, whose number others store or send."""
    match node:
        case ast.Name(id=name):
            return name.isupper()
        case ast.Attribute(value=owner, attr=name):
            of = last_name(owner) or ""
            return name.isupper() and (not of[:1].isupper() or of.isupper())
        case _:
            return False


def _is_same(left: ast.expr, right: ast.expr) -> bool:
    """Says whether two values are always the same: `x` and `x`, `1` and `1`, or `PORT` and `8080`."""
    if _is_constant(left) and _is_constant(right):
        return True
    for one, other in ((left, right), (right, left)):
        # A named text is a key that others read, so a test may pin it.
        if _is_named_constant(one) and _is_constant(other):
            return not isinstance(other, ast.Constant) or not isinstance(
                other.value, str | bool | None
            )
    # A call can give another value each time.
    return ast.dump(left) == ast.dump(right) and not any(
        isinstance(node, ast.Call | ast.Await) for node in ast.walk(left)
    )


def _is_always_true(node: ast.expr) -> bool:
    match node:
        case ast.Constant(value=value):
            return bool(value)
        case ast.Compare(left=left, ops=[ast.Eq() | ast.Is()], comparators=[right]):
            return _is_same(left, right)
        case _:
            return False


@dataclass(frozen=True, slots=True)
class _Checks:
    """Knows what in a file checks something."""

    imports: dict[str, str]
    # The functions of the file that check something.
    helpers: frozenset[str] = frozenset()

    def can_fail(self, node: ast.AST) -> bool:
        """Says whether one node makes a test fail when the code is wrong."""
        match node:
            case ast.Assert(test=test):
                return not _is_always_true(test)
            case ast.Raise():
                return True
            case ast.Call():
                return self._call(node)
            case _:
                return False

    def _call(self, node: ast.Call) -> bool:
        name = last_name(node.func) or ""
        match name, node.args:
            case "assertTrue", [value, *_]:
                return not _is_always_true(value)
            case "assertEqual" | "assertEquals" | "assertIs", [left, right, *_]:
                return not _is_same(left, right)
        # `subprocess.run(command, check=True)`
        if _is_check_name(name) or any(given.arg == "check" for given in node.keywords):
            return True
        whole = full_name(node.func, self.imports)
        if whole:
            return whole.startswith(".") or not _HELPERS.isdisjoint(
                words(whole.rpartition(".")[0])
            )
        return name in self.helpers

    def any_in(self, node: ast.AST) -> bool:
        return any(map(self.can_fail, ast.walk(node)))


def _checks(source: Source) -> _Checks:
    """Finds the functions of a file that check something, also through one another."""
    functions = [
        scope for scope in scopes(source.tree) if not isinstance(scope, ast.Module)
    ]
    helpers: frozenset[str] = frozenset()
    while True:
        checks = _Checks(source.imports, helpers)
        found = frozenset(one.name for one in functions if checks.any_in(one))
        if found == helpers:
            return checks
        helpers = found


def _is_test_class(node: ast.ClassDef) -> bool:
    """Says whether pytest or unittest looks for tests in a class."""
    names = [node.name, *(last_name(base) or "" for base in node.bases)]
    return any("Test" in name for name in names)


def _is_fixture(function: Function) -> bool:
    return any(
        last_name(one.func if isinstance(one, ast.Call) else one) == "fixture"
        for one in function.decorator_list
    )


def _tests(source: Source) -> Iterator[Function]:
    """Gives the functions that a runner calls as tests."""

    def within(body: list[ast.stmt], *, is_collected: bool) -> Iterator[Function]:
        for node in body:
            if isinstance(node, ast.ClassDef):
                if _is_test_class(node):
                    yield from within(node.body, is_collected=True)
            elif (
                is_collected
                and isinstance(node, ast.FunctionDef | ast.AsyncFunctionDef)
                and node.name.startswith("test")
                and not _is_fixture(node)
            ):
                yield node

    stem = PurePath(source.path).stem
    is_collected = stem.startswith("test") or stem.endswith("_test")
    yield from within(source.tree.body, is_collected=is_collected)


def _only_runs(source: Source, test: Function) -> bool:
    """Says whether a test without a check runs code, and doesn't look as if it checked something.

    On public code most of these show on purpose that nothing raises. Go's unfailabletest draws the same line.
    """
    nodes = list(own_nodes(test))
    # What is left of the assertions can't fail, and a pause stands where the check should be.
    pretends = any(
        isinstance(node, ast.Assert)
        or isinstance(node, ast.Call)
        and (name := last_name(node.func))
        and (_is_check_name(name) or name == "wait_for_timeout")
        for node in nodes
    )
    return (
        any(
            isinstance(node, _RUNS)
            # `@njit` compiles the function under it.
            or isinstance(node, ast.FunctionDef | ast.AsyncFunctionDef)
            and node.decorator_list
            for node in nodes
        )
        and not pretends
        and next(_waits(source, test), None) is None
    )


def _failable_tests(source: Source) -> Iterator[Report]:
    if not source.is_test:
        return
    checks = _checks(source)
    for test in _tests(source):
        if checks.any_in(test) or _only_runs(source, test):
            continue
        yield source.at(
            test,
            f"{test.name} passes whatever the code does: assert what the code gives back, "
            "or say with pytest.raises what it refuses",
        )


# ---- plain-http

_CLIENTS = (
    "aiohttp.", "httpx.", "httpx2.", "requests.", "urllib.request.", "urllib3.", "websocket.", "websockets.",
)  # fmt: skip
_CLIENT_TYPES = frozenset({
    "AsyncClient", "Client", "ClientConnection", "ClientSession", "HTTPConnectionPool", "HTTPSConnectionPool",
    "PoolManager", "ProxyManager", "Session", "WebSocket", "WebSocketApp", "WebSocketClientProtocol",
})  # fmt: skip
_OPENS = frozenset({
    "AsyncClient", "Client", "ClientSession", "Request", "WebSocketApp", "connect", "create_connection", "delete",
    "get", "head", "options", "patch", "post", "put", "request", "stream", "urlopen", "urlretrieve", "ws_connect",
})  # fmt: skip
# They take the method first: `requests.request("POST", url)`.
_TAKE_METHOD = frozenset({"Request", "request", "stream", "urlopen"})
# What the variable of a client is called, where the code doesn't show how it is made.
_CLIENT_NAMES = frozenset({"client", "http", "session"})
# A part of a text that the code doesn't show.
_HOLE = "\0"
# The start of an address without encryption, and what comes after its host. The first name of the host may be one
# that the code doesn't show: `http://{region}.example.com`.
_PLAIN = re.compile(
    r"(http|ws)://(?:[^/?#@]*@)?(\[[^\]]*\]|(?:\0\.)?[^/:?#\0]+)(?:[/:?#]|\Z)", re.I
)
# Names inside one machine or one network, a cluster's namespaces included: `prometheus.monitoring`.
_OWN_NAMES = re.compile(
    r"(?:[^.]*|.*\.(?:arpa|consul|corp|default|home|internal|intranet|lan|local|localdomain|localhost|logging"
    r"|monitoring|observability|prod|production|staging|svc|test|[a-z]+-[a-z-]+))\.?",
    re.I,
)
_FIELD = re.compile(r"%[^a-zA-Z%]*[a-zA-Z]|\{[^{}]*\}")


def _is_inside(host: str) -> bool:
    """Says whether a host is inside one machine or one network."""
    try:
        return not ipaddress.ip_address(host.strip("[]")).is_global
    except ValueError:
        return _OWN_NAMES.fullmatch(host) is not None


def _text(
    node: ast.AST | None, values: Values, seen: frozenset[str] = frozenset()
) -> str:
    """Gives the text of an expression, with a hole for each part that the code doesn't show."""

    def text(part: ast.AST | None) -> str:
        return _text(part, values, seen)

    def fill(form: str, given: list[ast.expr]) -> str:
        left = iter(given)
        return _FIELD.sub(lambda _: text(next(left, None)), form)

    match node:
        case ast.Constant(value=str(whole)):
            return whole
        case ast.Name(id=name) if name in values and name not in seen:
            return _text(values[name], values, seen | {name})
        case ast.Attribute(value=ast.Name(id="self" | "cls" as me), attr=name) if (
            f"{me}.{name}" in values
        ):
            return text(values[f"{me}.{name}"])
        case ast.JoinedStr(values=parts) | ast.TemplateStr(values=parts):
            return "".join(map(text, parts))
        case ast.FormattedValue(value=value) | ast.Interpolation(value=value):
            return text(value)
        case ast.BinOp(left=left, op=ast.Add(), right=right):
            return text(left) + text(right)
        case ast.BinOp(left=ast.Constant(value=str(form)), op=ast.Mod(), right=right):
            return fill(form, right.elts if isinstance(right, ast.Tuple) else [right])
        case ast.Call(
            func=ast.Attribute(value=ast.Constant(value=str(form)), attr="format"),
            args=given,
        ):
            return fill(form, given)
        # `httpx.URL("http://...")` and `urljoin(base, path)`
        case ast.Call(func=function, args=[first, *more]) if last_name(function) in {
            "URL",
            "urljoin",
        }:
            return text(first) + ("/" if more else "")
        case _:
            return _HOLE


def _is_client_annotation(
    annotation: ast.expr | None, imported: dict[str, str]
) -> bool:
    if annotation is None:
        return False
    return any(
        isinstance(part, ast.Name | ast.Attribute)
        and (full_name(part, imported) or "").startswith(_CLIENTS)
        and last_name(part) in _CLIENT_TYPES
        for part in ast.walk(annotation)
    )


def _typed_clients(scope: Scope, imported: dict[str, str]) -> set[str]:
    found: set[str] = set()
    if not isinstance(scope, ast.Module):
        for param in (
            *scope.args.posonlyargs,
            *scope.args.args,
            *scope.args.kwonlyargs,
        ):
            if _is_client_annotation(param.annotation, imported):
                found.add(param.arg)
    for node in own_nodes(scope):
        match node:
            case ast.AnnAssign(target=ast.Name(id=name), annotation=ann) if (
                _is_client_annotation(ann, imported)
            ):
                found.add(name)
    return found


def _is_client(
    node: ast.expr, values: Values, imported: dict[str, str], typed: set[str]
) -> bool:
    """Says whether this is a client, by its type annotation, how it is made, or its name."""
    if isinstance(node, ast.Name) and node.id in typed:
        return True
    made = _held(node, values)
    maker = full_name(made.func, imported) if isinstance(made, ast.Call) else None
    if maker and maker.startswith(_CLIENTS):
        return True
    named = node.func if isinstance(node, ast.Call) else node
    return words(last_name(named) or "")[-1] in _CLIENT_NAMES


def _opened(
    call: ast.Call, values: Values, imported: dict[str, str], typed: set[str]
) -> list[ast.expr]:
    """Gives what can be the address in a call of an HTTP client."""
    opens = last_name(call.func)
    if opens not in _OPENS:
        return []
    if not (full_name(call.func, imported) or "").startswith(_CLIENTS) and (
        not isinstance(call.func, ast.Attribute)
        or not _is_client(call.func.value, values, imported, typed)
    ):
        return []
    named = [
        given.value
        for given in call.keywords
        if given.arg in {"base_url", "uri", "url"}
    ]
    return [*call.args[: 2 if opens in _TAKE_METHOD else 1], *named]


def _class_value(node: ast.stmt) -> Iterator[tuple[str, ast.Constant]]:
    """Gives `ROOT` of `ROOT = "http://api.example.com"` in a class, also with a type."""
    match node:
        case (
            ast.Assign(targets=[ast.Name(id=name)], value=ast.Constant() as value)
            | ast.AnnAssign(target=ast.Name(id=name), value=ast.Constant() as value)
        ):
            yield name, value


def _class_constants(tree: ast.Module) -> dict[int, Values]:
    """Gives what each method reads as `self.ROOT` or `cls.ROOT`, where nothing else sets it."""
    found: dict[int, Values] = {}
    stored = {
        node.attr
        for node in every_node(tree)
        if isinstance(node, ast.Attribute) and isinstance(node.ctx, ast.Store)
    }
    for owner in every_node(tree):
        if not isinstance(owner, ast.ClassDef):
            continue
        constants: Values = {
            f"{me}.{name}": value
            for node in owner.body
            for name, value in _class_value(node)
            if name not in stored
            for me in ("self", "cls")
        }
        found |= {id(method): constants for method in owner.body}
    return found


def _plain_http(source: Source) -> Iterator[Report]:
    if source.is_test or "://" not in source.text:
        return
    module_values = _values(source.tree)
    module_typed = _typed_clients(source.tree, source.imports)
    constants = _class_constants(source.tree)
    # What each function and method of the file stands in.
    owners = {
        id(node): id(owner)
        for owner in every_node(source.tree)
        if isinstance(owner, ast.ClassDef | ast.Module)
        for node in owner.body
    }
    calls: list[tuple[ast.Call, tuple[int, str], Values, list[ast.expr]]] = []
    # Those that hand a parameter to a client, with its place and its name.
    takers: dict[tuple[int, str], tuple[int, str]] = {}
    for scope in scopes(source.tree):
        values = module_values
        typed = module_typed
        given: list[str] = []
        hidden: set[str] = set()
        owner = owners.get(id(scope), 0)
        if not isinstance(scope, ast.Module):
            stored = {
                node.id
                for node in own_nodes(scope)
                if isinstance(node, ast.Name) and isinstance(node.ctx, ast.Store)
            }
            hidden = stored | _parameters(scope)
            seen = {
                name: value
                for name, value in module_values.items()
                if name not in hidden
            }
            values = seen | constants.get(id(scope), {}) | _values(scope)
            typed = (module_typed - hidden) | _typed_clients(scope, source.imports)
            given = [one.arg for one in (*scope.args.posonlyargs, *scope.args.args)]
            given = ["" if name in stored else name for name in given]
            if given[:1] in (["self"], ["cls"]):
                given = given[1:]
        for node in own_nodes(scope):
            if not isinstance(node, ast.Call):
                continue
            opened = _opened(node, values, source.imports, typed)
            runs = 0, ""
            match node.func:
                case ast.Name(id=name) if name not in hidden | source.imports.keys():
                    runs = id(source.tree), name
                case ast.Attribute(value=ast.Name(id="self" | "cls"), attr=name):
                    runs = owner, name
            calls.append((node, runs, values, opened))
            for address in opened:
                # Nobody else can call a function that stands in another one.
                if (
                    owner
                    and not isinstance(scope, ast.Module)
                    and isinstance(address, ast.Name)
                    and address.id in given
                ):
                    place = given.index(address.id), address.id
                    takers[owner, scope.name] = place
    for call, runs, values, opened in calls:
        # `self._load(url)` hands the address on.
        if not opened and runs in takers:
            handed = _argument(call, *takers[runs])
            opened = [handed] if handed else []
        for address in opened:
            found = _PLAIN.match(_text(address, values))
            if found and not _is_inside(found[2]):
                yield source.at(
                    address,
                    f"everyone between here and {found[2].replace(_HOLE, '*')} can read and change this, "
                    f"tokens and card numbers included: use {found[1].lower()}s://",
                )


# ---- stop-signal


def _is_signal(node: ast.AST, name: str, imported: dict[str, str]) -> bool:
    """Says whether this is `signal.SIGINT`, also as `SIGINT` and `signal.Signals.SIGINT`."""
    return full_name(node, imported) in {f"signal.{name}", f"signal.Signals.{name}"}


# First words of a function that writes a signal down, or sends it to a process.
_TELLS = frozenset({
    "critical", "debug", "error", "exception", "info", "kill", "killpg", "log", "print", "raise", "send", "terminate",
    "trace", "warn", "warning",
})  # fmt: skip


def _tells(call: ast.Call) -> bool:
    """Says whether a call logs or sends a signal: `log.info(signal.SIGTERM, name)`, `send(signal.SIGTERM, pid)`."""
    return words(last_name(call.func) or "")[0] in _TELLS


# They put a signal into a list or a set of the ones that a loop handles.
_COLLECTS = frozenset({"add", "append", "extend", "insert", "update"})


def _registers_term(source: Source) -> bool:
    """Says whether the file hands SIGTERM to something that can handle it: a list, a dict of handlers, or a helper.

    A `SIGTERM` that the file only sends, logs or compares handles nothing.
    """

    def is_term(node: ast.AST | None) -> bool:
        return node is not None and _is_signal(node, "SIGTERM", source.imports)

    def holds_term(node: ast.AST) -> bool:
        return any(map(is_term, ast.walk(node)))

    for node in every_node(source.tree):
        match node:
            case ast.Call(func=ast.Attribute(attr=method), args=args) if (
                method in _COLLECTS and any(map(holds_term, args))
            ):
                return True
            # `on(signal.SIGTERM, stop)`: the handler comes after it, and `os.kill(child, signal.SIGTERM)` has none.
            case ast.Call(args=[*_, _] as args, keywords=keywords) if not _tells(node):
                after = [
                    *zip(args, args[1:], strict=False),
                    *(
                        (args[-1], one.value)
                        for one in keywords
                        if one.arg in {"callback", "handler"}
                    ),
                ]
                if any(
                    is_term(caught) and not isinstance(handler, ast.Constant)
                    for caught, handler in after
                ):
                    return True
            case ast.Dict(keys=keys) if any(map(is_term, keys)):
                return True
            case ast.Subscript(slice=key, ctx=ast.Store()) if is_term(key):
                return True
            case ast.List(elts=items) | ast.Tuple(elts=items) | ast.Set(elts=items) if (
                any(map(is_term, items))
                and any(_is_signal(one, "SIGINT", source.imports) for one in items)
            ):
                return True
            # `@on(signal.SIGTERM)`
            case (
                ast.FunctionDef(decorator_list=decorators)
                | ast.AsyncFunctionDef(decorator_list=decorators)
            ) if any(map(holds_term, decorators)):
                return True
    return False


def _stop_signal(source: Source) -> Iterator[Report]:
    if source.is_test or "SIGINT" not in source.text:
        return
    # `for one in (signal.SIGINT, signal.SIGHUP): signal.signal(one, stop)`
    loops = {
        node.target.id: node.iter
        for node in every_node(source.tree)
        if isinstance(node, ast.For) and isinstance(node.target, ast.Name)
    }
    default = ("signal.SIG_", "signal.default_int_handler")
    first_sigint: ast.Call | None = None
    handles_term = False
    for call, values in _calls(source):
        is_handler = (
            full_name(call.func, source.imports) == "signal.signal"
            or last_name(call.func) == "add_signal_handler"
        )
        if not is_handler:
            continue
        caught = _argument(call, 0, "signalnum", "sig")
        handler = _argument(call, 1, "handler", "callback")
        if caught is None or handler is None:
            continue
        if isinstance(caught, ast.Name):
            caught = _held(loops.get(caught.id, caught), values) or caught
        if any(_is_signal(one, "SIGTERM", source.imports) for one in ast.walk(caught)):
            handles_term = True
        # The default stops the program, and a worker leaves Ctrl+C to its parent.
        if (full_name(handler, source.imports) or "").startswith(default):
            continue
        if first_sigint is None and any(
            _is_signal(one, "SIGINT", source.imports) for one in ast.walk(caught)
        ):
            first_sigint = call
    if first_sigint is not None and not handles_term and not _registers_term(source):
        yield source.at(
            first_sigint,
            "Kubernetes, Docker and systemd stop a service with SIGTERM, and this file handles only SIGINT: "
            "give both the same handler",
        )


# ---- telemetry-keys

# There is one for each user, request or event. Their IDs belong on a span, and on no metric.
_ENTITIES = frozenset({
    "user", "enduser", "request", "req", "session", "trace", "span", "order", "customer", "account", "device",
    "message", "msg", "event", "transaction", "payment", "correlation", "conversation", "visitor",
})  # fmt: skip
# A last word that leaves one value for each ID: `user_id_hash`.
_SAME_ID = frozenset({"value", "raw", "hash"})
_VECTORS = frozenset({"Counter", "Enum", "Gauge", "Histogram", "Info", "Summary"})
_INSTRUMENTS = frozenset({
    "create_counter", "create_gauge", "create_histogram", "create_up_down_counter", "create_observable_counter",
    "create_observable_gauge", "create_observable_up_down_counter",
})  # fmt: skip
_METRIC_NAMES = frozenset({"counter", "gauge", "histogram", "metric"})


def _is_unbounded(key: str) -> bool:
    """Says whether a label with this name takes a new value for each user, request or event."""
    parts = words(key)
    while len(parts) > 1 and parts[-1] in _SAME_ID:
        parts.pop()
    last = parts[-1]
    if last in {"id", "ids"}:
        return len(parts) > 1 and parts[-2] in _ENTITIES
    return last == "uuid" or last.endswith("id") and last[:-2] in _ENTITIES


def _pieces(node: ast.expr) -> Iterator[ast.expr]:
    """Gives the variables that a text is made of. What a function makes of one is another value."""
    match node:
        case ast.Name() | ast.Attribute():
            yield node
        case ast.JoinedStr(values=parts) | ast.TemplateStr(values=parts):
            for part in parts:
                yield from _pieces(part)
        case (
            ast.FormattedValue(value=value)
            | ast.Interpolation(value=value)
            | ast.Call(func=ast.Name(id="str"), args=[value])
        ):
            yield from _pieces(value)
        case ast.BinOp(left=left, right=right):
            yield from _pieces(left)
            yield from _pieces(right)
        case (
            ast.Tuple(elts=parts)
            | ast.Call(
                func=ast.Attribute(value=ast.Constant(), attr="format"), args=parts
            )
        ):
            for part in parts:
                yield from _pieces(part)


def _dynamic(node: ast.expr | None) -> str | None:
    """Gives the variable that makes a name or a key a new one each time: `order_id` in `f"order {order_id}"`."""
    for piece in _pieces(node) if node else ():
        name = last_name(piece) or ""
        # `SpanAttributes.ENDUSER_ID` is a constant, and one name.
        if name.isupper():
            continue
        if isinstance(piece, ast.Attribute) and (owner := last_name(piece.value)):
            name = f"{owner}.{name}"
        if (
            name in {"id", "self.id", "uuid"}
            or _is_unbounded(name)
            or is_personal(name)
        ):
            return name
    return None


def _is_fact(value: ast.expr | None) -> bool:
    """Says whether a value is a yes, a no, a count or a text of the code itself, whatever its key is."""
    match value:
        case ast.Constant() | ast.Compare():
            return True
        case ast.UnaryOp(op=ast.Not()):
            return True
        case ast.Call(func=ast.Name(id="bool" | "isinstance" | "len")):
            return True
        case _:
            return False


@dataclass(frozen=True, slots=True)
class _Telemetry:
    """Reads the names that one call gives to a span or a metric."""

    source: Source
    call: ast.Call
    values: Values

    def reports(self) -> Iterator[Report]:
        call = self.call
        owner = call.func.value if isinstance(call.func, ast.Attribute) else None
        method = last_name(call.func) or ""
        whole = full_name(call.func, self.source.imports) or ""
        if whole.startswith("prometheus_client.") and method in _VECTORS:
            yield from self._name(0, "name")
            labels = _held(_argument(call, 2, "labelnames"), self.values)
            for key in labels.elts if isinstance(labels, ast.List | ast.Tuple) else ():
                yield from self._key(key, None, is_metric=True)
        elif method in _INSTRUMENTS:
            yield from self._name(0, "name")
        elif method in {"start_as_current_span", "start_span"}:
            yield from self._name(0, "name")
            yield from self._keys(_argument(call, len(call.args), "attributes"))
        elif owner is None:
            return
        elif self._ends_in(owner, frozenset({"span"})):
            if method == "set_attribute" and (key := _argument(call, 0, "key")):
                yield from self._key(key, _argument(call, 1, "value"), is_metric=False)
            elif method == "set_attributes":
                yield from self._keys(_argument(call, 0, "attributes"))
            elif method == "add_event":
                yield from self._keys(_argument(call, 1, "attributes"))
        elif method in {"add", "record", "set"} and self._is_metric(owner):
            yield from self._keys(_argument(call, 1, "attributes"), is_metric=True)

    def _is_metric(self, owner: ast.expr) -> bool:
        made = _held(owner, self.values)
        if isinstance(made, ast.Call):
            return last_name(made.func) in _INSTRUMENTS
        return self._ends_in(owner, _METRIC_NAMES)

    @staticmethod
    def _ends_in(owner: ast.expr, listed: frozenset[str]) -> bool:
        """Reads the last word of `current_span` and of `trace.get_current_span()`."""
        named = owner.func if isinstance(owner, ast.Call) else owner
        return words(last_name(named) or "")[-1] in listed

    def _name(self, at: int, name: str) -> Iterator[Report]:
        node = _argument(self.call, at, name)
        if node and (found := _dynamic(node)):
            yield self.source.at(
                node,
                f"{found} makes a new name for each value, so nothing adds up under one: "
                "give it a fixed name, and put the value on the span as an attribute",
            )

    def _keys(
        self, node: ast.expr | None, *, is_metric: bool = False
    ) -> Iterator[Report]:
        given = _held(node, self.values)
        if isinstance(given, ast.Dict):
            for key, value in zip(given.keys, given.values, strict=True):
                if key:
                    yield from self._key(key, value, is_metric=is_metric)

    def _key(
        self, node: ast.expr, value: ast.expr | None, *, is_metric: bool
    ) -> Iterator[Report]:
        named = _held(node, self.values)
        if isinstance(named, ast.Constant):
            key = str(named.value)
        elif (constant := last_name(node)) and constant.isupper():
            key = constant
        else:
            if found := _dynamic(node):
                yield self.source.at(
                    node,
                    f"{found} makes a new key for each value: give it a fixed key, and put {found} in the value",
                )
            return
        if _is_fact(value):
            return
        if is_metric and _is_unbounded(key):
            yield self.source.at(
                node,
                f"the label {key} takes a new value for each user or request, and every value is a new time series: "
                "drop it, and put the ID on the span or in the log",
            )
        elif is_personal(key):
            where = "a metric" if is_metric else "a span"
            yield self.source.at(
                node,
                f"{key} is personal data or a secret, and more people read {where} than the database: "
                "drop it, or put the user's ID on the span",
            )


def _telemetry_keys(source: Source) -> Iterator[Report]:
    hints = ("span", "metric", "counter", "gauge", "histogram", "prometheus_client")
    if not any(hint in source.text for hint in hints):
        return
    for call, values in _calls(source):
        yield from _Telemetry(source, call, values).reports()


# ---- test-clock

_SLEEPS = frozenset({"anyio.sleep", "asyncio.sleep", "time.sleep", "trio.sleep"})
# With one of these a sleep passes at once.
_FAKE_CLOCKS = ("MockClock", "VirtualClock", "autojump_clock", "looptime")
# These tests drive a real browser or a real service, whose clock nobody can fake.
_REAL = frozenset({"e2e", "integration"})
_SKIP_MARKS = frozenset({"integration", "e2e", "redis"})
_ASYNC_TICK = 0.001
_CLOCKS = frozenset({
    "datetime.datetime.now", "time.monotonic", "time.monotonic_ns", "time.perf_counter",
    "time.perf_counter_ns", "time.time", "time.time_ns",
})  # fmt: skip
# They answer with what they are given, so only that can change.
_PLAIN_FUNCTIONS = frozenset({
    "abs", "all", "any", "bool", "float", "int", "len", "list", "max", "min", "set", "sorted", "str", "sum", "tuple",
})  # fmt: skip
_LIMITS = frozenset({"fail_after", "move_on_after", "raises", "timeout", "timeout_at"})
_NOTHING = frozenset({
    "assertFalse", "assertIsNone", "assertNotIn", "assert_not_awaited", "assert_not_called",
})  # fmt: skip

type Loop = ast.For | ast.AsyncFor | ast.While


def _is_nothing(node: ast.expr) -> bool:
    match node:
        case ast.Constant(value=value):
            return not value
        case ast.List(elts=[]) | ast.Tuple(elts=[]) | ast.Dict(keys=[]):
            return True
        case _:
            return False


def _expects_nothing(node: ast.stmt) -> bool:
    """Says whether a statement checks that something didn't happen: no signal says so, and a test has to wait."""
    match node:
        case ast.Assert(test=ast.UnaryOp(op=ast.Not())):
            return True
        case ast.Assert(test=ast.Compare(ops=[ast.NotIn()])):
            return True
        case ast.Assert(
            test=ast.Compare(ops=[ast.Eq() | ast.Is()], comparators=[value])
        ):
            return _is_nothing(value)
        case ast.Expr(value=ast.Call(func=function, args=given)):
            name = last_name(function)
            return name in _NOTHING or (
                name == "assertEqual" and any(map(_is_nothing, given))
            )
        case _:
            return False


def _only_raises(node: ast.stmt) -> bool:
    """Says whether this is `if thread.error: raise thread.error`."""
    return isinstance(node, ast.If) and all(
        isinstance(one, ast.Raise) for one in [*node.body, *node.orelse]
    )


def _shows_nothing(block: list[ast.stmt], at: int) -> bool:
    """Says whether the check after a wait shows that nothing came, or that nothing changed."""
    rest = [node for node in block[at + 1 :] if not _only_raises(node)]
    if not rest:
        return False
    check = rest[0]
    # The same check stands before the wait too.
    if isinstance(check, ast.Assert) and ast.dump(check) in map(ast.dump, block[:at]):
        return True
    # `before = stream.reads`, right before the wait, and `assert stream.reads == before`.
    match [*block[:at][-1:], check]:
        case [
            ast.Assign(targets=[ast.Name(id=kept)], value=old),
            ast.Assert(
                test=ast.Compare(
                    left=now, ops=[ast.Eq()], comparators=[ast.Name(id=name)]
                )
            ),
        ] if name == kept and ast.dump(old) == ast.dump(now):
            return True
    if isinstance(check, ast.Assign) and isinstance(check.targets[0], ast.Name):
        # `rows = load()` looks, and the next statement about `rows` checks.
        name = check.targets[0].id
        check = next(
            (
                node
                for node in rest[1:]
                if any(
                    isinstance(one, ast.Name) and one.id == name
                    for one in ast.walk(node)
                )
            ),
            check,
        )
    return _expects_nothing(check)


@dataclass(frozen=True, slots=True)
class _Polling:
    """A loop around a pause. It polls when it ends because what it looks at has changed.

    A loop that looks only at the clock, at its own count or at the row of a table is a fixed wait. Go's testclock
    draws the same line, and invariants/test-clock.md holds the cases.
    """

    loop: Loop
    function: Function
    parents: dict[ast.AST, ast.AST]
    imports: dict[str, str]

    def polls(self) -> bool:
        if isinstance(self.loop, ast.While) and self._can_change(self.loop.test):
            return True
        nodes = list(ast.walk(self.loop))
        ways_out = [node for node in nodes if self._leaves(node)]
        # `if not ready(): continue` decides on what follows.
        skips = any(
            isinstance(node, ast.If)
            and isinstance(node.body[-1], ast.Continue)
            and self._can_change(node.test)
            for node in nodes
        )
        return bool(ways_out) and (skips or any(map(self._is_answer, ways_out)))

    def _around(self, node: ast.AST) -> Iterator[ast.AST]:
        """Gives what stands around a node in the loop, from the inside."""
        while node is not self.loop:
            node = self.parents[node]
            yield node

    def _leaves(self, node: ast.AST) -> bool:
        """Says whether this is a `return`, or a `break` that is the loop's own."""
        if not isinstance(node, ast.Return | ast.Break):
            return False
        inside = (ast.FunctionDef, ast.AsyncFunctionDef, ast.Lambda)
        if isinstance(node, ast.Break):
            inside = (*inside, ast.For, ast.AsyncFor, ast.While)
        return not any(
            isinstance(one, inside) and one is not self.loop
            for one in self._around(node)
        )

    def _is_answer(self, way_out: ast.AST) -> bool:
        for node in self._around(way_out):
            match node:
                # `try: connect(); break`, and `except OSError: return` for a server that has to stop.
                case ast.Try():
                    return True
                case ast.If(test=test) | ast.Match(subject=test):
                    if self._can_change(test):
                        return True
        return False

    def _own(self) -> set[str]:
        """Gives the names that the loop itself moves on: its rows, and its count."""
        found: set[str] = set()
        if not isinstance(self.loop, ast.While):
            found |= {
                node.id
                for node in ast.walk(self.loop.target)
                if isinstance(node, ast.Name)
            }
        for node in ast.walk(self.loop):
            match node:
                case ast.AugAssign(target=ast.Name(id=name), value=ast.Constant()):
                    found.add(name)
        return found

    def _counts(self, node: ast.expr) -> bool:
        """Says whether this is the clock, the loop's own count, or a sum with one of them."""
        match node:
            case ast.BinOp(left=left, right=right):
                return self._counts(left) or self._counts(right)
            case ast.Compare(left=left, comparators=others):
                return any(map(self._counts, [left, *others]))
            case ast.Call(func=function) if (
                full_name(function, self.imports) in _CLOCKS
                or last_name(function) == "time"
            ):
                return True
        while isinstance(node, ast.Attribute | ast.Subscript | ast.Call):
            node = node.func if isinstance(node, ast.Call) else node.value
        return isinstance(node, ast.Name) and node.id in self._own()

    def _can_change(self, node: ast.expr, seen: frozenset[str] = frozenset()) -> bool:
        """Says whether a value can be another one after a pause, for a reason other than time or the count."""
        if not isinstance(node, ast.Constant | ast.BoolOp) and self._counts(node):
            return False
        match node:
            case ast.Name(id=name):
                return name not in seen and self._variable_changes(name, seen | {name})
            case ast.Attribute():
                return True
            case ast.Call(func=ast.Name(id=function), args=given) if (
                function in _PLAIN_FUNCTIONS
            ):
                return any(self._can_change(one, seen) for one in given)
            case ast.Call():
                return True
            case _:
                return any(
                    self._can_change(one, seen)
                    for one in ast.iter_child_nodes(node)
                    if isinstance(one, ast.expr)
                )

    def _variable_changes(self, name: str, seen: frozenset[str]) -> bool:
        inside: list[ast.expr] = []
        outside: list[ast.expr] = []
        in_loop = set(ast.walk(self.loop))
        for node in ast.walk(self.function):
            match node:
                case ast.Nonlocal(names=names) | ast.Global(names=names) if (
                    name in names
                ):
                    return True
                case (
                    ast.Assign(targets=[ast.Name(id=target)], value=value)
                    | ast.AnnAssign(
                        target=ast.Name(id=target), value=ast.expr() as value
                    )
                    | ast.AugAssign(target=ast.Name(id=target), value=value)
                    | ast.NamedExpr(target=ast.Name(id=target), value=value)
                ) if target == name:
                    (inside if node in in_loop else outside).append(value)
        if inside:
            return any(self._can_change(value, seen) for value in inside)
        # A list or an object can be filled by something else, and a number can't.
        return not any(_is_constant(value) or self._counts(value) for value in outside)


def _waits(source: Source, function: Function) -> Iterator[tuple[ast.Call, str]]:
    """Gives the sleeps of a function that wait for a set time and for nothing else."""
    parents = {
        child: node
        for node in ast.walk(function)
        for child in ast.iter_child_nodes(node)
    }
    # Where each statement stands.
    places: dict[ast.AST, tuple[list[ast.stmt], int]] = {
        node: (block, at)
        for owner in ast.walk(function)
        for _, block in ast.iter_fields(owner)
        if isinstance(block, list)
        for at, node in enumerate(block)
        if isinstance(node, ast.stmt)
    }
    for call in own_nodes(function):
        if not isinstance(call, ast.Call):
            continue
        name = full_name(call.func, source.imports)
        given = _argument(call, 0, "secs", "delay", "seconds")
        if name not in _SLEEPS or given is None or _is_nothing(given):
            continue
        if (
            name == "asyncio.sleep"
            and isinstance(given, ast.Constant)
            and isinstance(given.value, int | float)
            and not isinstance(given.value, bool)
            and given.value <= _ASYNC_TICK
        ):
            continue
        around: list[ast.AST] = [call]
        while around[-1] is not function:
            around.append(parents[around[-1]])
        # `wait_for(asyncio.sleep(9), 1)` waits for no sleep.
        if name != "time.sleep" and not isinstance(around[1], ast.Await):
            continue
        if any(_has_limit(node) or isinstance(node, ast.Lambda) for node in around):
            continue
        statement = next(node for node in around if isinstance(node, ast.stmt))
        if _shows_nothing(*places[statement]):
            continue
        if any(
            isinstance(node, ast.For | ast.AsyncFor | ast.While)
            and _Polling(node, function, parents, source.imports).polls()
            for node in around
        ):
            continue
        yield call, name


def _has_limit(node: ast.AST) -> bool:
    """Says whether this is `with timeout(1):`, so that a sleep in it is what gets cut off."""
    return isinstance(node, ast.With | ast.AsyncWith) and any(
        isinstance(item.context_expr, ast.Call)
        and last_name(item.context_expr.func) in _LIMITS
        for item in node.items
    )


def _is_skip_mark(node: ast.AST) -> bool:
    """Says whether an expression names `@pytest.mark.{integration,e2e,redis}`."""
    if isinstance(node, ast.Call):
        node = node.func
    return (
        isinstance(node, ast.Attribute)
        and node.attr in _SKIP_MARKS
        and last_name(node.value) == "mark"
    )


def _has_skip_mark(decorators: list[ast.expr]) -> bool:
    return any(_is_skip_mark(dec) for dec in decorators)


def _has_module_skip_mark(tree: ast.Module) -> bool:
    for node in tree.body:
        match node:
            case (
                ast.Assign(targets=[ast.Name(id="pytestmark")], value=value)
                | ast.AnnAssign(
                    target=ast.Name(id="pytestmark"), value=ast.expr() as value
                )
            ):
                if any(_is_skip_mark(part) for part in ast.walk(value)):
                    return True
    return False


def _skipped_by_class_mark(tree: ast.Module) -> set[int]:
    skipped: set[int] = set()
    for node in every_node(tree):
        if isinstance(node, ast.ClassDef) and _has_skip_mark(node.decorator_list):
            skipped.update(id(child) for child in ast.walk(node))
    return skipped


def _test_clock(source: Source) -> Iterator[Report]:
    path = PurePath(source.path)
    if (
        not source.is_test
        or "sleep" not in source.text
        or any(clock in source.text for clock in _FAKE_CLOCKS)
        or not _REAL.isdisjoint(re.split(r"[/_-]", path.with_suffix("").as_posix()))
        or _has_module_skip_mark(source.tree)
    ):
        return
    checks = _checks(source)
    tests = set(_tests(source))
    skipped = _skipped_by_class_mark(source.tree)
    for scope in scopes(source.tree):
        if (
            isinstance(scope, ast.Module)
            or id(scope) in skipped
            or _has_skip_mark(scope.decorator_list)
        ):
            continue
        is_run = scope in tests or _is_fixture(scope)
        # A function that sleeps and then checks nothing stands in for slow code.
        last_check = max(
            (
                node.lineno
                for node in own_nodes(scope)
                if isinstance(node, ast.Assert | ast.Call) and checks.can_fail(node)
            ),
            default=0,
        )
        for call, name in _waits(source, scope):
            if not is_run and call.lineno > last_check:
                continue
            yield source.at(
                call,
                f"{name} is too short on a busy machine and too long on every other one: "
                "wait for the thing itself, or give the code a clock that the test moves",
            )


RULES: tuple[Rule, ...] = (
    Rule(
        "failable-tests", "a test that passes whatever the code does", _failable_tests
    ),
    Rule("plain-http", "a request to another machine over http://", _plain_http),
    Rule("stop-signal", "a service that handles SIGINT and not SIGTERM", _stop_signal),
    Rule(
        "telemetry-keys",
        "personal data on a span, and an ID in a metric or a name",
        _telemetry_keys,
    ),
    Rule("test-clock", "a test that sleeps for a set time", _test_clock),
)
