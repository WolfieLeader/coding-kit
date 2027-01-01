"""The rules about queries and transactions.

Three layers: a query as tokens, what the names of a function hold, and the six rules. A query is read as
tokens, so a word in a comment, a text or a subquery is never taken for one of the statement around it.
"""

import ast
import re
from collections.abc import Callable, Iterable, Iterator, Sequence
from dataclasses import dataclass, field
from enum import Enum, auto
from pathlib import PurePath

from coding_kit.names import words
from coding_kit.scope import (
    Block,
    Function,
    every_node,
    full_name,
    last_name,
    own_nodes,
    scopes,
)
from coding_kit.source import Report, Rule, Source

# ---------------------------------------------------------------------------------------------------------
# A query as tokens
# ---------------------------------------------------------------------------------------------------------

# Stands in a text for a value that the code puts there.
_HOLE = "\0"
_TOKEN = re.compile(
    r"""
    (?P<skip>\s+|--[^\n]*|/\*.*?(?:\*/|\Z))
    |(?P<text>'(?:''|[^'])*(?:'|\Z)|\$(?P<tag>(?:[A-Za-z_]\w*)?)\$.*?(?:\$(?P=tag)\$|\Z))
    |(?P<name>"[^"]*"|`[^`]*`)
    |(?P<value>\$\d+|\?\d*|%s|%\(\w+\)s|:[A-Za-z_]\w*|@\w+)
    |(?P<hole>\0|\{[^{}']*\})
    |(?P<word>[^\W\d][\w$]*)
    |(?P<sign>::|[<>!=]+|.)
    """,
    re.VERBOSE | re.DOTALL,
)


@dataclass(frozen=True, slots=True)
class _Token:
    """A piece of a query. A word is in capitals, and a parenthesis has the depth of what is around it."""

    kind: str
    text: str
    depth: int
    # Which of the values that the code puts into the text this is.
    hole: int = -1

    def is_word(self, *listed: str) -> bool:
        return self.kind == "word" and self.text in listed

    def is_sign(self, *listed: str) -> bool:
        return self.kind == "sign" and self.text in listed

    def is_name(self) -> bool:
        return self.kind in {"word", "name", "hole", "value"}


_END = _Token("end", "", -1)


def _statements(query: str) -> list[list[_Token]]:
    """Cuts a query into its statements."""
    found: list[list[_Token]] = [[]]
    depth = 0
    for match in _TOKEN.finditer(query):
        kind, text = match.lastgroup or "", match[0]
        if match["text"] is not None:
            kind, text = "text", text.strip("'")
        if kind == "skip":
            continue
        if text == ";" and depth == 0:
            found.append([])
            continue
        if text == ")":
            depth = max(depth - 1, 0)
        if kind == "word":
            text = text.upper()
        elif kind == "name":
            text = text[1:-1].upper()
        elif kind == "value" and text.startswith("%("):
            text = f":{text[2:-2]}"
        hole = query.count(_HOLE, 0, match.start()) if text == _HOLE else -1
        found[-1].append(_Token(kind, text, depth, hole))
        if text == "(":
            depth += 1
    return [tokens for tokens in found if tokens]


def _at(tokens: list[_Token], index: int) -> _Token:
    return tokens[index] if 0 <= index < len(tokens) else _END


def _rest(tokens: list[_Token], start: int, depth: int) -> list[_Token]:
    """Gives what follows, up to the parenthesis that closes around it."""
    for end in range(start, len(tokens)):
        if tokens[end].depth < depth:
            return tokens[start:end]
    return tokens[start:]


# What ends the list of tables after FROM.
_CLAUSES = frozenset({
    "WHERE", "GROUP", "HAVING", "ORDER", "LIMIT", "OFFSET", "FETCH", "FOR", "WINDOW", "UNION", "EXCEPT", "INTERSECT",
    "RETURNING", "SET",
})  # fmt: skip
# The database's own tables hold no column of ours.
_CATALOGS = frozenset({"INFORMATION_SCHEMA", "PG_CATALOG"})
_NO_ALIAS = _CLAUSES | {
    "AS", "ON", "USING", "JOIN", "INNER", "LEFT", "RIGHT", "FULL", "CROSS", "NATURAL", "OUTER", "TABLESAMPLE",
}  # fmt: skip


def _named_queries(tokens: list[_Token]) -> set[str]:
    """Gives the names that a WITH makes: `recent` of `WITH recent AS (SELECT ...)`."""
    found: set[str] = set()
    for i, token in enumerate(tokens):
        if not token.is_word("AS"):
            continue
        after = i + 1
        while _at(tokens, after).is_word("NOT", "MATERIALIZED"):
            after += 1
        if _at(tokens, after).is_sign("("):
            name = i - 1
            # `recent (id, name) AS (`
            if _at(tokens, name).is_sign(")"):
                name -= 1
                while _at(tokens, name).depth > token.depth:
                    name -= 1
                name -= 1
            found.add(_at(tokens, name).text)
    return found


def _tables(
    tokens: list[_Token], start: int, depth: int, named: set[str]
) -> dict[str, bool]:
    """Gives each source after FROM by its alias, and whether it is a table.

    A subquery, a query of a WITH and a function name their own columns. Of a table whose name the code puts there,
    nobody can name them.
    """
    found: dict[str, bool] = {}
    i = start
    is_source = True
    while (token := _at(tokens, i)).depth >= depth:
        i += 1
        if token.depth > depth:
            continue
        if token.is_word(*_CLAUSES):
            break
        if token.is_word("JOIN") or token.is_sign(","):
            is_source = True
        elif is_source and not token.is_word("LATERAL", "ONLY"):
            is_source = False
            is_table = token.is_name()
            name = token
            while _at(tokens, i).is_sign(".") and is_table:
                name = _at(tokens, i + 1)
                i += 2
            is_table = (
                name.kind in {"word", "name"}
                and token.text not in _CATALOGS
                and name.text not in named
                and not name.text.startswith(("SQLITE_", "PG_"))
                and not _at(tokens, i).is_sign("(")
            )
            # Over the parentheses of a subquery or of a function.
            while _at(tokens, i).depth > depth or _at(tokens, i).is_sign("(", ")"):
                i += 1
            if _at(tokens, i).is_word("AS"):
                i += 1
            alias = _at(tokens, i)
            has_alias = alias.kind in {"word", "name"} and not alias.is_word(*_NO_ALIAS)
            found[alias.text if has_alias else name.text] = is_table
    return found


def _reads_every_column(tokens: list[_Token]) -> bool:
    """Says whether a statement gives each column of a table: `SELECT *`, `SELECT u.*` or `RETURNING *`."""
    # A view and a table keep the columns that they are made with, and a plan has no row.
    if tokens[0].is_word("CREATE", "EXPLAIN"):
        return False
    named = _named_queries(tokens)
    lists = [
        i
        for i, token in enumerate(tokens)
        if token.is_word("SELECT", "RETURNING")
        # Nobody gets the rows of `EXISTS (SELECT ...)`.
        and not _at(tokens, i - 2).is_word("EXISTS")
    ]
    outer = min((tokens[i].depth for i in lists), default=0)
    is_inside = is_passed_on = False
    for i in lists:
        depth = tokens[i].depth
        end, stars = _stars(tokens, i)
        is_select = _at(tokens, end).is_word("FROM")
        tables = _tables(tokens, end + 1, depth, named) if is_select else {}
        is_every = any(
            any(tables.values())
            # `SELECT {table}.* FROM ({found}) {table}` reads any table, so nobody can name its columns.
            if star is None or (star == _HOLE and star not in tables)
            else tables.get(star, True)
            for star in stars
        )
        if tokens[i].is_word("RETURNING"):
            is_every = bool(stars)
        elif not is_select or _asks_for_no_row(_rest(tokens, end, depth)):
            is_every = False
        if depth > outer:
            is_inside |= is_every
            continue
        if is_every:
            return True
        # `SELECT json_agg(u) FROM (SELECT * FROM users) u`
        is_passed_on |= bool(stars) or any(
            tokens[at].kind in {"word", "name"}
            and tables.get(tokens[at].text) is False
            and not _at(tokens, at - 1).is_sign(".")
            and not _at(tokens, at + 1).is_sign(".")
            for at in range(i + 1, end)
        )
    # The rows of a CTE or a subquery stay in the database, unless the statement around it gives them all.
    return is_inside and is_passed_on


def _stars(tokens: list[_Token], start: int) -> tuple[int, list[str | None]]:
    """Gives where the list of a SELECT or a RETURNING ends, and the owner of each star in it."""
    depth = tokens[start].depth
    stars: list[str | None] = []
    end = start + 1
    while (one := _at(tokens, end)).depth >= depth and not one.is_word(
        "FROM", *_CLAUSES
    ):
        if one.is_sign("*"):
            before = tokens[end - 1]
            if before.is_sign("."):
                stars.append(tokens[end - 2].text)
            elif (
                before.is_word("SELECT", "RETURNING", "DISTINCT", "ALL")
                or before.is_sign(",")
                or (before.is_sign(")") and _after_distinct_on(tokens, end - 1, depth))
            ):
                stars.append(None)
        end += 1
        # A word of a function's arguments ends no list: `extract(year FROM created_at)`.
        while _at(tokens, end).depth > depth:
            end += 1
    return end, stars


def _after_distinct_on(tokens: list[_Token], close_at: int, depth: int) -> bool:
    """Says whether the `)` at `close_at` closes `DISTINCT ON (...)`."""
    open_at = close_at - 1
    while open_at >= 0 and (
        tokens[open_at].depth > depth or not tokens[open_at].is_sign("(")
    ):
        open_at -= 1
    return (
        open_at >= 2
        and _at(tokens, open_at - 1).is_word("ON")
        and _at(tokens, open_at - 2).is_word("DISTINCT")
    )


def _asks_for_no_row(rest: list[_Token]) -> bool:
    """`LIMIT 0` only asks whether the query is valid, or which columns there are."""
    return any(
        one.depth == rest[0].depth
        and one.is_word("LIMIT")
        and _at(rest, i + 1).is_sign("0")
        for i, one in enumerate(rest)
    )


@dataclass(frozen=True, slots=True)
class _Write:
    """An UPDATE or a DELETE in a statement: what stands after its table, at its own depth."""

    is_update: bool
    rest: list[_Token]


def _writes(tokens: list[_Token]) -> Iterator[_Write]:
    # The body of a trigger or a rule runs for a row, and not here.
    if tokens[0].is_word("CREATE"):
        return
    for i, token in enumerate(tokens):
        if token.is_word("DELETE") and _at(tokens, i + 1).is_word("FROM"):
            at = i + 2
        elif token.is_word("UPDATE"):
            at = i + 1
            # `UPDATE OR IGNORE users` of SQLite
            if _at(tokens, at).is_word("OR"):
                at += 2
        else:
            continue
        if _at(tokens, at).is_word("ONLY"):
            at += 1
        # `ON CONFLICT DO UPDATE SET` and `ON UPDATE SET NULL` name no table.
        if not _at(tokens, at).is_name() or _at(tokens, at).is_word("SET"):
            continue
        at += 1
        while _at(tokens, at).is_sign("."):
            at += 2
        if _at(tokens, at).is_word("AS"):
            at += 1
        if _at(tokens, at).kind in {"word", "name"} and not _at(tokens, at).is_word(
            *_NO_ALIAS
        ):
            at += 1
        is_update = token.is_word("UPDATE")
        if is_update and not _at(tokens, at).is_word("SET"):
            continue
        yield _Write(is_update, _rest(tokens, at, token.depth))


def _changes_every_row(tokens: list[_Token]) -> bool:
    """Says whether a statement has a write with no WHERE. A part that the code puts there may be one."""
    for write in _writes(tokens):
        is_limited = False
        for before, token in zip([_END, *write.rest], write.rest, strict=False):
            if token.depth > write.rest[0].depth:
                continue
            is_part = token.kind in {"hole", "value"} and not before.is_sign(
                "=", "+", "-", "*", "/", "|", "::", "<", ">"
            )
            if is_part or token.is_word("WHERE", "LIMIT"):
                is_limited = True
        if not is_limited:
            return True
    return False


# What ends with the transaction, or is the whole server's.
_NO_SESSION = frozenset(
    {"LOCAL", "TRANSACTION", "CONSTRAINTS", "GLOBAL", "PERSIST", "PERSIST_ONLY"}
)
_LOCK = re.compile(r"PG_(?:TRY_)?ADVISORY_(?:UN)?LOCK(?:_SHARED|_ALL)?")


def _session_state(tokens: list[_Token]) -> str | None:
    """Gives what a statement leaves on its connection, such as `SET`, `lock` or `LISTEN`."""
    first, second, third = (_at(tokens, i) for i in range(3))
    if first.is_word("SET") and not second.is_word(*_NO_SESSION):
        i = 2
        while _at(tokens, i).is_sign("."):
            i += 2
        is_setting = second.is_name() and (
            _at(tokens, i).is_sign("=") or _at(tokens, i).is_word("TO")
        )
        if second.is_word("SESSION", "ROLE") or (
            second.is_word("TIME") and third.is_word("ZONE")
        ):
            return "SET"
        if is_setting and second.kind != "value":
            return "SET"
    if first.is_word("LISTEN", "UNLISTEN") and (
        second.is_name() or second.is_sign("*")
    ):
        return "LISTEN"
    if first.is_word("DISCARD") and second.is_word(
        "ALL", "PLANS", "SEQUENCES", "TEMP", "TEMPORARY"
    ):
        return "DISCARD"
    if first.is_word("DEALLOCATE") and second.is_name():
        return "DEALLOCATE"
    if first.is_word("PREPARE") and not second.is_word("TRANSACTION"):
        return "PREPARE"
    if first.is_word("CREATE") and second.is_word("TEMP", "TEMPORARY"):
        ends = any(
            token.is_word("COMMIT") and _at(tokens, i + 1).is_word("DROP")
            for i, token in enumerate(tokens)
        )
        return "temporary table" if third.is_word("TABLE") and not ends else None
    for i, token in enumerate(tokens):
        if token.kind != "word" or not _at(tokens, i + 1).is_sign("("):
            continue
        if _LOCK.fullmatch(token.text):
            return "lock"
        if token.text == "SET_CONFIG":
            given = _rest(tokens, i + 2, token.depth + 1)
            commas = [
                at
                for at, one in enumerate(given)
                if one.is_sign(",") and one.depth == token.depth + 1
            ]
            last = given[commas[1] + 1 :] if len(commas) > 1 else []
            if last and (
                last[0].is_word("FALSE")
                or (
                    last[0].kind == "text"
                    and last[0].text.strip().lower()
                    in {"f", "false", "0", "n", "no", "off"}
                )
            ):
                return "set_config"
    return None


def _resets_state(tokens: list[_Token]) -> bool:
    """Says whether a statement resets session settings: RESET or DISCARD."""
    return tokens[0].is_word("RESET", "DISCARD")


def _unlocks_advisory(tokens: list[_Token]) -> bool:
    """Says whether a statement releases session advisory locks."""
    return (tokens[0].is_word("DISCARD") and _at(tokens, 1).is_word("ALL")) or any(
        token.kind == "word" and token.text.startswith("PG_ADVISORY_UNLOCK")
        for token in tokens
    )


def _locks(tokens: list[_Token]) -> bool:
    """Says whether a statement makes the second of two writers wait, or refuses it."""
    text = " ".join(token.text for token in tokens if token.kind == "word")
    return bool(
        re.search(
            r"\bFOR (?:NO KEY )?UPDATE\b|\bISOLATION LEVEL (?:SERIALIZABLE|REPEATABLE READ)\b"
            r"|\bPG_\w*ADVISORY_\w*LOCK|^BEGIN (?:IMMEDIATE|EXCLUSIVE)\b|^LOCK\b",
            text,
        )
    )


# ---------------------------------------------------------------------------------------------------------
# What the names of a function hold
# ---------------------------------------------------------------------------------------------------------

type _Path = tuple[tuple[int, str], ...]
type _Place = tuple[int, int]


class _How(Enum):
    IS = auto()
    # It keeps what the name had: `text += more`, `found = found.where(...)`, `filters.append(one)`.
    ADDS = auto()


@dataclass(frozen=True, slots=True)
class _Given:
    """A value that a name gets, where the code gives it, and in which branches."""

    value: ast.expr
    how: _How
    end: _Place
    path: _Path
    node: ast.AST


@dataclass(frozen=True, slots=True)
class _Text:
    """A text as the code puts it together, with a hole for each value that this file doesn't show."""

    text: str
    place: ast.expr
    holes: tuple[ast.expr, ...] = ()

    def plus(self, other: _Text) -> _Text:
        return _Text(self.text + other.text, self.place, self.holes + other.holes)


def _key(node: ast.AST) -> str | None:
    """Gives a name, a field or an item as it is written: `pool`, `self.pool` or `row['balance']`."""
    match node:
        case ast.Name(id=name):
            return name
        case ast.Attribute(value=owner, attr=name):
            before = _key(owner)
            return before and f"{before}.{name}"
        case ast.Subscript(value=owner, slice=ast.Constant(value=item)):
            before = _key(owner)
            return before and f"{before}[{item!r}]"
        case _:
            return None


def _start(node: ast.expr) -> _Place:
    return node.lineno, node.col_offset


def _end(node: ast.expr) -> _Place:
    return node.end_lineno or node.lineno, node.end_col_offset or node.col_offset


def _awaited(node: ast.expr) -> ast.expr:
    while isinstance(node, ast.Await):
        node = node.value
    return node


def _chain(
    node: ast.expr, imports: dict[str, str] | None = None
) -> tuple[ast.expr, list[tuple[str, ast.Call]]]:
    """Cuts `delete(User).where(a).returning(b)` into `delete(User)`, and its methods from left to right."""
    methods: list[tuple[str, ast.Call]] = []
    node = _awaited(node)
    while isinstance(node, ast.Call) and isinstance(node.func, ast.Attribute):
        if imports is not None and (full_name(node.func, imports) or "").startswith(
            _ORMS
        ):
            break
        methods.append((node.func.attr, node))
        node = _awaited(node.func.value)
    methods.reverse()
    return node, methods


def _leaves(body: list[ast.stmt]) -> bool:
    return bool(body) and isinstance(
        body[-1], ast.Return | ast.Raise | ast.Continue | ast.Break
    )


# They give their first argument back, as a query.
_WRAPS = frozenset({"text", "SQL", "TextClause", "RawSQL", "dedent", "cleandoc"})
# They give the text that they are called on back.
_KEEPS = frozenset(
    {
        "format",
        "strip",
        "lstrip",
        "rstrip",
        "bindparams",
        "columns",
        "execution_options",
    }
)


@dataclass(slots=True)
class _Names:
    """What the names of a function, or of the module, hold."""

    source: Source
    scope: ast.Module | Function
    module: _Names | None = None
    nodes: list[ast.AST] = field(default_factory=list)
    given: dict[str, list[_Given]] = field(default_factory=dict)
    paths: dict[int, _Path] = field(default_factory=dict)
    ifs: dict[int, ast.If] = field(default_factory=dict)
    parameters: dict[str, ast.expr | None] = field(default_factory=dict)
    ran: list[_Query] | None = None

    def __post_init__(self) -> None:
        if not isinstance(self.scope, ast.Module):
            of = self.scope.args
            for one in (*of.posonlyargs, *of.args, *of.kwonlyargs):
                self.parameters[one.arg] = one.annotation
        left: list[tuple[ast.AST, _Path]] = [
            (node, ()) for node in reversed(self.scope.body)
        ]
        while left:
            node, path = left.pop()
            self.nodes.append(node)
            self.paths[id(node)] = path
            self._note(node, path)
            if not isinstance(node, ast.FunctionDef | ast.AsyncFunctionDef):
                left.extend(reversed(list(self._children(node, path))))

    def _children(self, node: ast.AST, path: _Path) -> Iterator[tuple[ast.AST, _Path]]:
        """Gives what is in a node. What may not run gets a path of its own."""
        if isinstance(node, ast.If):
            self.ifs[id(node)] = node
        for name, value in ast.iter_fields(node):
            is_branch = (
                isinstance(node, ast.If | ast.For | ast.AsyncFor | ast.While)
                and name in {"body", "orelse"}
            ) or isinstance(node, ast.ExceptHandler | ast.match_case)
            below = (*path, (id(node), name)) if is_branch else path
            for one in value if isinstance(value, list) else [value]:
                if isinstance(one, ast.AST):
                    yield one, below

    def _note(self, node: ast.AST, path: _Path) -> None:
        """Notes what a node gives to which name."""
        pairs: Sequence[tuple[ast.expr, ast.expr]] = []
        how = _How.IS
        match node:
            case ast.Assign(targets=targets, value=value):
                pairs = [(target, value) for target in targets]
            case (
                ast.AnnAssign(target=target, value=ast.expr() as value)
                | ast.NamedExpr(target=target, value=value)
            ):
                pairs = [(target, value)]
            case ast.AugAssign(target=target, value=value):
                pairs, how = [(target, value)], _How.ADDS
            case (
                ast.For(target=target, iter=value)
                | ast.AsyncFor(target=target, iter=value)
            ):
                pairs = [(target, value)]
            case ast.withitem(context_expr=value, optional_vars=ast.expr() as target):
                pairs = [(target, value)]
            case ast.Call(
                func=ast.Attribute(value=target, attr="append" | "extend" | "insert"),
                args=[*_, value],
            ):
                pairs, how = [(target, value)], _How.ADDS
        for target, value in pairs:
            for one in (
                target.elts if isinstance(target, ast.Tuple | ast.List) else [target]
            ):
                key = _key(one)
                if key is None:
                    continue
                is_own = isinstance(one, ast.Name) and any(
                    isinstance(part, ast.Name) and part.id == key
                    for part in ast.walk(value)
                )
                given = _Given(
                    value, _How.ADDS if is_own else how, _end(value), path, node
                )
                self.given.setdefault(key, []).append(given)

    def reach(self, key: str, use: ast.expr) -> list[_Given]:
        """Gives what a name can hold where it is used: the last value that it surely got, and each one after it."""
        if key not in self.given:
            is_parameter = key.partition(".")[0].partition("[")[0] in self.parameters
            return (
                []
                if self.module is None or is_parameter
                else self.module.given.get(key, [])
            )
        path = self.paths.get(id(use), ())
        before = [one for one in self.given[key] if one.end <= _start(use)]
        for i in range(len(before) - 1, -1, -1):
            if (
                before[i].how is _How.IS
                and before[i].path == path[: len(before[i].path)]
            ):
                return before[i:]
        return before

    def always(self, given: _Given, key: str, use: ast.expr) -> bool:
        """Says whether a name surely got this before it is used, and not only in one branch."""
        path = self.paths.get(id(use), ())
        if given.path == path[: len(given.path)]:
            return True
        at = next(
            i
            for i, part in enumerate(given.path)
            if part != (path[i] if i < len(path) else None)
        )
        block, branch = given.path[at]
        node = self.ifs.get(block)
        if node is None:
            return False
        other = "orelse" if branch == "body" else "body"
        if _leaves(node.orelse if branch == "body" else node.body):
            return True
        if any((block, other) in one.path for one in self.given.get(key, [])):
            return True
        # `if name is None and team is None: raise` before it says that one of them is there.
        asked = {part.id for part in ast.walk(node.test) if isinstance(part, ast.Name)}
        return self.is_guarded(asked)

    def is_guarded(self, asked: set[str]) -> bool:
        """Says whether the function leaves early after a question about one of these names."""
        return any(
            _leaves(one.body)
            and any(
                isinstance(part, ast.Name) and part.id in asked
                for part in ast.walk(one.test)
            )
            for one in self.ifs.values()
        )

    def queries(self) -> list[_Query]:
        """Gives each call that runs a query."""
        if self.ran is None:
            found = [
                _query(node, self) for node in self.nodes if isinstance(node, ast.Call)
            ]
            self.ran = [one for one in found if one]
        return self.ran

    def texts(self, node: ast.expr, seen: frozenset[int] = frozenset()) -> list[_Text]:
        """Gives the texts that an expression can be, and none for what this file doesn't show."""
        node = _awaited(node)
        match node:
            case ast.Constant(value=str(text)) as at:
                return [_Text(text, at)]
            case ast.JoinedStr(values=values) | ast.TemplateStr(values=values) as at:
                return [self._joined(values, at, seen)]
            case ast.BinOp(op=ast.Add()):
                parts: list[ast.expr] = []
                while isinstance(node, ast.BinOp) and isinstance(node.op, ast.Add):
                    parts.append(node.right)
                    node = node.left
                found = self.texts(node, seen)
                for part in reversed(parts):
                    found = [one.plus(self._part(part, seen)) for one in found]
                return found
            case ast.BinOp(op=ast.Mod(), left=left):
                return self.texts(left, seen)
            case ast.IfExp(body=body, orelse=other):
                return self.texts(body, seen) + self.texts(other, seen)
            case ast.NamedExpr(value=value):
                return self.texts(value, seen)
            case ast.Call(func=ast.Attribute(value=owner, attr=method)) if (
                method in _KEEPS
            ):
                return self.texts(owner, seen)
            case ast.Call(func=func, args=[first, *_]) if last_name(func) == "Composed":
                return self._composed(first, node, seen)
            case ast.Call(func=func, args=[first, *_]) if last_name(func) in _WRAPS:
                return self.texts(first, seen)
            case ast.Name() | ast.Attribute() as at:
                return self._held(at, seen)
            case _:
                return []

    def _composed(
        self, arg: ast.expr, at: ast.expr, seen: frozenset[int]
    ) -> list[_Text]:
        """Joins the pieces passed to `psycopg.sql.Composed([...])`."""

        def join_parts(parts: list[ast.expr], below: frozenset[int]) -> _Text:
            if not parts:
                return _Text("", at)
            found = self._part(parts[0], below)
            for part in parts[1:]:
                found = found.plus(self._part(part, below))
            return found

        match arg:
            case ast.List(elts=parts) | ast.Tuple(elts=parts):
                return [join_parts(parts, seen)]
            case ast.Name() | ast.Attribute():
                key = _key(arg)
                if key is None:
                    return []
                found: list[_Text] = []
                for given in self.reach(key, arg):
                    if id(given.value) in seen:
                        continue
                    below = seen | {id(given.value)}
                    if given.how is _How.IS and isinstance(
                        given.value, ast.List | ast.Tuple
                    ):
                        found.append(join_parts(given.value.elts, below))
                    elif given.how is _How.ADDS and self.always(given, key, arg):
                        more = self._part(given.value, below)
                        found = [one.plus(more) for one in found]
                return found
            case _:
                return []

    def _part(self, node: ast.expr, seen: frozenset[int]) -> _Text:
        """Gives a part of a longer text, or a hole for it."""
        if isinstance(node, ast.Constant):
            return _Text(str(node.value), node)
        found = self.texts(node, seen)
        return found[0] if len(found) == 1 else _Text(_HOLE, node, (node,))

    def _joined(
        self, values: list[ast.expr], at: ast.expr, seen: frozenset[int]
    ) -> _Text:
        found = _Text("", at)
        for value in values:
            inside = (
                value.value
                if isinstance(value, ast.FormattedValue | ast.Interpolation)
                else value
            )
            found = found.plus(self._part(inside, seen))
        return found

    def _held(self, node: ast.expr, seen: frozenset[int]) -> list[_Text]:
        key = _key(node)
        if key is None:
            return []
        found: list[_Text] = []
        for given in self.reach(key, node):
            if id(given.value) in seen:
                continue
            below = seen | {id(given.value)}
            if given.how is _How.IS:
                found += self.texts(given.value, below)
            elif self.always(given, key, node):
                is_after = isinstance(given.node, ast.AugAssign)
                more = (
                    self._part(given.value, below)
                    if is_after
                    else _Text(_HOLE, node, (node,))
                )
                found = [one.plus(more) for one in found]
        return found


# ---------------------------------------------------------------------------------------------------------
# The queries of a file
# ---------------------------------------------------------------------------------------------------------

# The methods of the drivers and of SQLAlchemy that run their first argument.
_RUNS = frozenset({
    "execute", "executemany", "executescript", "execute_many", "exec_driver_sql", "exec", "fetch", "fetchrow",
    "fetchval", "fetchmany", "fetch_one", "fetch_all", "fetch_val", "iterate", "scalar", "scalars", "prepare", "stream",
    "stream_scalars", "cursor", "raw", "query", "sql", "read_sql", "read_sql_query",
})  # fmt: skip
_QUERY_KEYWORDS = frozenset({"query", "sql", "statement", "stmt", "operation"})
# The words of our own functions that run a query: `run_query`, `fetch_users_by_sql`.
_RUN_WORDS = frozenset({"execute", "exec", "fetch", "query", "sql", "scalar", "select"})
_STARTS = re.compile(r"\s*(?:SELECT|INSERT|UPDATE|DELETE|WITH|MERGE)\s")
_SETUP = frozenset(
    {
        "migration",
        "migrations",
        "migrate",
        "alembic",
        "setup",
        "bootstrap",
        "seed",
        "seeds",
    }
)
# They copy whole tables, so a query there may read every column. What it writes is checked as anywhere.
_COPIES = frozenset({"backup", "backups", "dump", "export", "exporter"})


@dataclass(frozen=True, slots=True)
class _Query:
    """A call that runs a query."""

    call: ast.Call
    query: ast.expr
    texts: list[_Text]

    @property
    def runs_on(self) -> ast.expr | None:
        return (
            self.call.func.value if isinstance(self.call.func, ast.Attribute) else None
        )


def _query(call: ast.Call, names: _Names) -> _Query | None:
    name = last_name(call.func)
    keywords = [one.value for one in call.keywords if one.arg in _QUERY_KEYWORDS]
    if name in _RUNS:
        # The arguments after the query are values of it, and a value is no query.
        first = [*call.args[:1], *keywords][:1]
        return _Query(call, first[0], names.texts(first[0])) if first else None
    if name and name not in _WRAPS and not _RUN_WORDS.isdisjoint(words(name)):
        for given in [*call.args, *keywords]:
            texts = [one for one in names.texts(given) if _STARTS.match(one.text)]
            if texts:
                return _Query(call, given, texts)
    return None


# Six rules ask about the same file, one after the other.
_LAST: list[tuple[Source, list[_Names]]] = []


def _all_names(source: Source) -> list[_Names]:
    """Gives what the module and each of its functions hold."""
    if not _LAST or _LAST[0][0] is not source:
        found: list[_Names] = []
        for scope in scopes(source.tree):
            found.append(_Names(source, scope, found[0] if found else None))
        _LAST[:] = [(source, found)]
    return _LAST[0][1]


def _loose_texts(names: _Names) -> Iterator[_Text]:
    """Gives the queries that a name, a list or the caller gets, and that other code runs.

    They start with a verb in capitals, because a sentence can start with "Select" too.
    """
    for node in names.nodes:
        match node:
            case (
                ast.Assign(targets=[target, *_], value=value)
                | ast.AnnAssign(target=target, value=ast.expr() as value)
            ):
                # What is added to it later can be its WHERE.
                if any(
                    one.how is _How.ADDS
                    for one in names.given.get(_key(target) or "", [])
                ):
                    continue
            case ast.Return(value=ast.expr() as value):
                pass
            case _:
                continue
        left = [value]
        while left:
            match left.pop():
                case (
                    ast.Dict(values=values)
                    | ast.List(elts=values)
                    | ast.Tuple(elts=values)
                ):
                    left.extend(values)
                case one:
                    yield from (
                        text for text in names.texts(one) if _STARTS.match(text.text)
                    )


def _is_setup(path: str, named: frozenset[str] = _SETUP) -> bool:
    """Says whether a file sets a database up: a migration, or a script that seeds it."""
    *folders, name = PurePath(path).parts
    return not named.isdisjoint([*folders, *words(name.partition(".")[0])])


def _wrong_texts(
    names: _Names, is_wrong: Callable[[list[_Token]], bool]
) -> Iterator[ast.expr]:
    """Gives the place of each query of a function, or of the module, that a rule calls wrong."""
    ran = [text for query in names.queries() for text in query.texts]
    for text in (*ran, *_loose_texts(names)):
        if any(is_wrong(tokens) for tokens in _statements(text.text)):
            yield text.place


# ---------------------------------------------------------------------------------------------------------
# select-columns
# ---------------------------------------------------------------------------------------------------------

_STAR = re.compile(r"\b(?:select|returning)\b", re.IGNORECASE)


def _select_columns(source: Source) -> Iterator[Report]:
    if "*" not in source.text or not _STAR.search(source.text):
        return
    if source.is_test or _is_setup(source.path, _SETUP | _COPIES):
        return
    message = (
        "this reads every column, also the ones that someone adds later, such as a password hash: "
        "name the columns that the code uses"
    )
    for names in _all_names(source):
        for place in _wrong_texts(names, _reads_every_column):
            yield source.at(place, message)


# ---------------------------------------------------------------------------------------------------------
# write-needs-where
# ---------------------------------------------------------------------------------------------------------

_WRITE = re.compile(r"\b(?:delete|update)\b", re.IGNORECASE)
_ORMS = ("sqlalchemy.", "sqlmodel.")
_FILTERS = frozenset({"where", "filter", "filter_by"})
_MAPPINGS = frozenset({"dict", "Dict", "Mapping", "MutableMapping", "TypedDict"})
# They give one dict: `body.model_dump()`.
_MAKES_DICT = frozenset({"dict", "model_dump", "asdict", "_asdict"})


def _write_needs_where(source: Source) -> Iterator[Report]:
    if not _WRITE.search(source.text) or source.is_test or _is_setup(source.path):
        return
    message = "this write changes every row when it has no WHERE: say which rows, or write WHERE true when it means all of them"
    for names in _all_names(source):
        if _means_every_row(names):
            continue
        for place in _wrong_texts(names, _changes_every_row):
            yield source.at(place, message)
        for node in names.nodes:
            if isinstance(node, ast.Call) and (write := _unfiltered(node, names)):
                yield source.at(write, message)


def _means_every_row(names: _Names) -> bool:
    """Says whether a function has every row in its name, and gets nothing that says which: `delete_all(conn)`."""
    if isinstance(names.scope, ast.Module):
        return False
    given = names.scope.args
    return (
        "all" in words(names.scope.name)
        and not given.vararg
        and not given.kwarg
        and all(
            name in {"self", "cls"} or _typed_kind(annotation) or _named_kind(name)
            for name, annotation in names.parameters.items()
        )
    )


def _unfiltered(call: ast.Call, names: _Names) -> ast.expr | None:
    """Gives the `delete(User)` or `update(User)` that a call runs with no filter, or with one that can be left out."""
    imports = names.source.imports
    owner, methods = _chain(call, imports)
    # `session.query(User).delete()` runs at once.
    if (
        methods
        and methods[-1][0] in {"delete", "update"}
        and any(name == "query" for name, _ in methods[:-1])
    ):
        is_ours = (last_name(owner) or "").endswith("session") or any(
            name.startswith(_ORMS) for name in imports.values()
        )
        return None if not is_ours or _has_filter(methods, names) else call
    keywords = [one.value for one in call.keywords if one.arg in _QUERY_KEYWORDS]
    first = [*call.args[:1], *keywords][:1]
    if last_name(call.func) not in _RUNS or not first:
        return None
    write = _bare_write(first[0], names, frozenset())
    return None if write and _is_row_by_row(call, write, names) else write


def _is_table(node: ast.expr, names: _Names, seen: frozenset[int]) -> bool:
    """Says whether an expression is a SQLAlchemy Table (`User.__table__` or `Table(...)`)."""
    match node:
        case ast.Attribute(attr="__table__"):
            return True
        case ast.Call():
            name = full_name(node.func, names.source.imports) or ""
            return name.startswith(_ORMS) and name.endswith(".Table")
        case ast.Name() | ast.Attribute():
            key = _key(node)
            if key is None:
                return False
            return any(
                id(given.value) not in seen
                and given.how is _How.IS
                and _is_table(given.value, names, seen | {id(given.value)})
                for given in names.reach(key, node)
            )
        case _:
            return False


def _is_row_by_row(call: ast.Call, write: ast.expr, names: _Names) -> bool:
    """Says whether an ORM session runs `update(User)` with a list, which finds each row by the key in it.

    One dict is the values of every row. So is each dict of the list on a table or on a connection, which know no key.
    """
    given = [
        *call.args[1:2],
        *(one.value for one in call.keywords if one.arg in {"params", "parameters"}),
    ]
    if not given or _is_mapping(given[0], names, frozenset()):
        return False
    match write:
        case ast.Call(func=func, args=[table, *_]) if last_name(func) == "update":
            return not _is_table(table, names, frozenset()) and not _is_core(
                call, names
            )
        case _:
            return False


def _is_core(call: ast.Call, names: _Names) -> bool:
    """Says whether a query runs on a connection or an engine of SQLAlchemy, and not on a session."""
    if not isinstance(call.func, ast.Attribute):
        return False
    owner = call.func.value
    if _is_connection_of_session(owner, names, frozenset()):
        return True
    key = _key(owner)
    kind = _kind(owner, names)
    # `tx` can be a session's, unless this code shows that an engine began it.
    return kind in _CORE or (
        kind is _Kind.TRANSACTION and key is not None and bool(names.reach(key, owner))
    )


def _is_connection_of_session(
    node: ast.expr, names: _Names, seen: frozenset[int]
) -> bool:
    """Says whether this is `session.connection()`, which reads no key either."""
    node = _awaited(node)
    if isinstance(node, ast.Call):
        return last_name(node.func) == "connection"
    key = _key(node)
    return key is not None and any(
        id(given.value) not in seen
        and given.how is _How.IS
        and _is_connection_of_session(given.value, names, seen | {id(given.value)})
        for given in names.reach(key, node)
    )


def _is_mapping(node: ast.expr, names: _Names, seen: frozenset[int]) -> bool:
    """Says whether the values of a query are one dict, or a tuple, which SQLAlchemy doesn't read by key either."""
    match _awaited(node):
        case ast.Dict() | ast.DictComp() | ast.Tuple():
            return True
        case ast.BinOp(left=left, op=ast.BitOr(), right=right):
            return _is_mapping(left, names, seen) or _is_mapping(right, names, seen)
        case ast.Call(func=func):
            return last_name(func) in _MAKES_DICT
        case ast.Name() | ast.Attribute() as at if key := _key(at):
            annotation = names.parameters.get(key)
            return _is_mapping_type(annotation) or any(
                id(given.value) not in seen
                and given.how is _How.IS
                and _is_mapping(given.value, names, seen | {id(given.value)})
                for given in names.reach(key, at)
            )
        case _:
            return False


def _is_mapping_type(annotation: ast.expr | None) -> bool:
    """Reads a type: `dict[str, int]` is one dict, and `list[dict[str, int]]` is none."""
    match annotation:
        case ast.Subscript(value=value):
            return _is_mapping_type(value)
        case ast.BinOp(left=left, op=ast.BitOr(), right=right):
            return _is_mapping_type(left) or _is_mapping_type(right)
        case None:
            return False
        case _:
            return last_name(annotation) in _MAPPINGS


def _bare_write(node: ast.expr, names: _Names, seen: frozenset[int]) -> ast.expr | None:
    imports = names.source.imports
    root, methods = _chain(node, imports)
    if _has_filter(methods, names):
        return None
    if isinstance(root, ast.Call):
        name = full_name(root.func, imports) or ""
        if name.startswith(_ORMS) and name.endswith((".delete", ".update")):
            return root
    if (
        methods
        and methods[0][0] in {"delete", "update"}
        and not methods[0][1].args
        and not methods[0][1].keywords
        and _is_table(root, names, seen)
    ):
        return methods[0][1]
    key = _key(root)
    if key is None:
        return None
    found: ast.expr | None = None
    for given in names.reach(key, root):
        if id(given.value) in seen:
            continue
        if given.how is _How.IS:
            found = found or _bare_write(given.value, names, seen | {id(given.value)})
        elif _has_filter(_chain(given.value, imports)[1], names) and names.always(
            given, key, root
        ):
            return None
    return found


def _has_filter(methods: list[tuple[str, ast.Call]], names: _Names) -> bool:
    """Says whether one of the filters is surely there: `.where(*filters)` has none when the list is empty."""
    return any(
        name in _FILTERS
        and (
            bool(call.keywords)
            or any(not _can_be_empty(one, names) for one in call.args)
        )
        for name, call in methods
    )


def _can_be_empty(node: ast.expr, names: _Names) -> bool:
    match node:
        # `and_(*filters)`
        case ast.Call(func=func, args=[_, *_] as given) if last_name(func) in {
            "and_",
            "or_",
        }:
            return all(_can_be_empty(one, names) for one in given)
        case ast.Starred(value=ast.List(elts=items) | ast.Tuple(elts=items)):
            return all(_can_be_empty(one, names) for one in items)
        case ast.Starred(value=ast.Name(id=key) as value):
            if names.is_guarded({key}):
                return False
            held = names.reach(key, value)
            return any(
                _is_empty(one.value) for one in held if one.how is _How.IS
            ) and not any(
                names.always(one, key, value) for one in held if one.how is _How.ADDS
            )
        case _:
            return False


def _is_empty(node: ast.expr) -> bool:
    match node:
        case ast.List(elts=[]) | ast.Tuple(elts=[]):
            return True
        case ast.Call(func=ast.Name(id="list"), args=[]):
            return True
        case _:
            return False


# ---------------------------------------------------------------------------------------------------------
# What runs a query
# ---------------------------------------------------------------------------------------------------------


class _Kind(Enum):
    POOL = auto()
    # `db`: a pool to one library, and a connection to another.
    DATABASE = auto()
    SESSION = auto()
    CONNECTION = auto()
    # A connection that goes back to its pool as the code leaves it.
    BORROWED = auto()
    # One that is rolled back when it goes back: a setting that nobody committed is gone, and a lock is not.
    ROLLED_BACK = auto()
    TRANSACTION = auto()


_KINDS = {
    "pool": _Kind.POOL, "engine": _Kind.POOL, "db": _Kind.DATABASE, "database": _Kind.DATABASE,
    "session": _Kind.SESSION, "conn": _Kind.CONNECTION, "connection": _Kind.CONNECTION, "cursor": _Kind.CONNECTION,
    "cur": _Kind.CONNECTION, "tx": _Kind.TRANSACTION, "trx": _Kind.TRANSACTION, "txn": _Kind.TRANSACTION,
    "transaction": _Kind.TRANSACTION,
}  # fmt: skip
# What SQLAlchemy runs a query on without a session.
_CORE = frozenset({_Kind.POOL, _Kind.CONNECTION, _Kind.BORROWED, _Kind.ROLLED_BACK})
# They make a pool: `create_engine(...)`.
_MAKES_POOL = frozenset({"create_engine", "create_async_engine", "create_pool"})


def _named_kind(name: str | None) -> _Kind | None:
    return _KINDS.get(words(name)[-1]) if name else None


def _typed_kind(annotation: ast.expr | None) -> _Kind | None:
    """Reads a type: `Session` of `Annotated[Session, Depends(get_db)]` is a session."""
    parts = ast.walk(annotation) if annotation else ()
    kinds = (
        _named_kind(last_name(part))
        for part in parts
        if isinstance(part, ast.Name | ast.Attribute)
    )
    return next(filter(None, kinds), None)


def _kind(
    node: ast.expr, names: _Names, seen: frozenset[int] = frozenset()
) -> _Kind | None:
    """Says what an expression is that runs queries: by its type, by what made it, or by its name."""
    node = _awaited(node)
    if isinstance(node, ast.Call):
        return _made(node, names, seen)
    key = _key(node)
    if key is None:
        return None
    if kind := _typed_kind(names.parameters.get(key)):
        return kind
    for given in reversed(names.reach(key, node)):
        if id(given.value) not in seen and (
            kind := _kind(given.value, names, seen | {id(given.value)})
        ):
            return kind
    return _named_kind(last_name(node))


def _made(call: ast.Call, names: _Names, seen: frozenset[int]) -> _Kind | None:
    name = last_name(call.func)
    owner = (
        _kind(call.func.value, names, seen)
        if isinstance(call.func, ast.Attribute)
        else None
    )
    match name:
        # `engine.connect().execution_options(isolation_level="AUTOCOMMIT")`
        case "cursor" | "execution_options":
            return owner
        case "connection":
            # psycopg_pool commits when the block ends, and puts the connection back as it is.
            return _Kind.BORROWED if owner is _Kind.POOL else owner or _Kind.CONNECTION
        case "connect" | "getconn" if owner is _Kind.POOL:
            return _Kind.ROLLED_BACK
        # asyncpg gives back every setting, lock and LISTEN of a connection that goes back to the pool.
        case "connect" | "getconn" | "acquire":
            return _Kind.CONNECTION
        case "begin" | "transaction":
            return (
                owner
                if owner
                in {
                    _Kind.SESSION,
                    _Kind.CONNECTION,
                    _Kind.BORROWED,
                    _Kind.ROLLED_BACK,
                }
                else _Kind.TRANSACTION
            )
        case _ if name in _MAKES_POOL:
            return _Kind.POOL
        case _:
            # `get_pool()`, `Session(engine)` and `ConnectionPool(url)`
            return _named_kind(name)


# ---------------------------------------------------------------------------------------------------------
# pooled-session
# ---------------------------------------------------------------------------------------------------------

_SESSION = re.compile(
    r"\bset\b|set_config|advisory|listen|discard|deallocate|prepare|create\s+temp",
    re.IGNORECASE,
)
_INSTEAD = {
    "SET": "use SET LOCAL in a transaction",
    "set_config": "pass true as the third argument, in a transaction",
    "lock": "use pg_advisory_xact_lock, which ends with the transaction",
    "LISTEN": "listen on a connection of its own",
    "DISCARD": "run it on the connection that you hold",
    "DEALLOCATE": "run it on the connection that you hold",
    "PREPARE": "run it on the connection that you hold",
    "temporary table": "make it with ON COMMIT DROP, in a transaction",
}
_STAYS = frozenset({"SET", "set_config", "lock"})
_TX_SETTINGS = frozenset({"SET", "set_config"})
# One connection for the whole block, so what the code does there reaches the same one.
_HELD = frozenset({_Kind.BORROWED, _Kind.ROLLED_BACK})


def _commits_itself(nodes: Iterable[ast.AST]) -> bool:
    """Says whether this code sets a connection or an engine to commit each statement: no rollback takes it back."""
    for node in nodes:
        match node:
            case ast.Constant(value=str(text)) if text.upper() == "AUTOCOMMIT":
                return True
            case (
                ast.Name(id="ISOLATION_LEVEL_AUTOCOMMIT")
                | ast.Attribute(attr="ISOLATION_LEVEL_AUTOCOMMIT")
                | ast.keyword(arg="autocommit", value=ast.Constant(value=True))
                | ast.Assign(
                    targets=[ast.Attribute(attr="autocommit")],
                    value=ast.Constant(value=True),
                )
                | ast.Call(
                    func=ast.Attribute(attr="set_autocommit"),
                    args=[ast.Constant(value=True)],
                )
            ):
                return True
    return False


def _loses_settings(names: _Names, kind: _Kind, ran: list[list[_Token]]) -> bool:
    """Says whether a rollback surely takes the settings of a connection back: the code's own, or its pool's."""
    calls = [node for node in names.nodes if isinstance(node, ast.Call)]
    called = {last_name(node.func) for node in calls}
    if "commit" in called or any(tokens[0].is_word("COMMIT") for tokens in ran):
        return False
    # The engine of the module can say it too.
    if _commits_itself((*names.nodes, *own_nodes(names.source.tree))):
        return False
    # `with conn.begin():` commits when the block ends.
    return (kind is _Kind.ROLLED_BACK and "begin" not in called) or any(
        last_name(node.func) == "rollback" and not names.paths[id(node)]
        for node in calls
    )


def _pooled_session(source: Source) -> Iterator[Report]:
    if source.is_test or not _SESSION.search(source.text) or _is_setup(source.path):
        return
    # In DuckDB most settings are those of the whole database.
    if any(name.partition(".")[0] == "duckdb" for name in source.imports.values()):
        return
    for names in _all_names(source):
        queries = names.queries()
        all_tokens = [
            tokens
            for one in queries
            for text in one.texts
            for tokens in _statements(text.text)
        ]
        resets = any(_resets_state(tokens) for tokens in all_tokens)
        unlocks = any(_unlocks_advisory(tokens) for tokens in all_tokens)
        for query in queries:
            states = {
                _session_state(tokens)
                for text in query.texts
                for tokens in _statements(text.text)
            } - {None}
            if not states or query.runs_on is None:
                continue
            kind = _kind(query.runs_on, names)
            if kind is None or kind is _Kind.CONNECTION:
                continue
            if kind in _HELD:
                is_lost = _loses_settings(names, kind, all_tokens)
                states &= _STAYS
                if unlocks:
                    states -= {"lock"}
                if resets or is_lost:
                    states -= _TX_SETTINGS
                if not states:
                    continue
            state = min(one for one in states if one)
            yield source.at(
                query.call,
                f"this {state} belongs to the connection, which goes back to the pool, and the next one to use it "
                f"gets it: {_INSTEAD[state]}",
            )


# ---------------------------------------------------------------------------------------------------------
# stale-write
# ---------------------------------------------------------------------------------------------------------

_UPDATE = re.compile(r"\bupdate\b", re.IGNORECASE)
# A number that is there to be compared.
_VERSION = re.compile(r"(?:LOCK_?)?VERSION|REVISION")
# What a WHERE asks to see whether the row is the same, or still this worker's.
_SAME_ROW = re.compile(
    r".*VERSION.*|REVISION|UPDATED_AT|LOCKED_BY|CLAIMED\w*|LEASE_?\w*"
)
_COMPARES = ("=", "<", ">", "<=", ">=")
_ROWS = frozenset({
    "fetchone", "fetchall", "fetchmany", "one", "one_or_none", "first", "all", "scalar", "scalar_one",
    "scalar_one_or_none", "scalars", "mappings", "tuples", "unique", "get",
})  # fmt: skip
# They give the same number back, in another form.
_NUMBERS = frozenset({"int", "float", "Decimal", "round", "abs", "max", "min"})


def _stale_write(source: Source) -> Iterator[Report]:
    if source.is_test or not _UPDATE.search(source.text):
        return
    message = (
        "this was read before the write, so of two requests at once one change is lost: "
        "let the database count, SET balance = balance - ..., or read the row with FOR UPDATE in the same transaction"
    )
    for names in _all_names(source):
        queries = names.queries()
        found = _Stale(names, queries)
        values = [one for query in queries for one in found.written(query)] + list(
            found.written_by_orm()
        )
        stale = [value for value, column in values if found.counts_on(value, column)]
        if stale and not found.is_locked():
            yield from (source.at(value, message) for value in stale)


@dataclass(slots=True)
class _Stale:
    """Looks for a number that was read, in what a function writes."""

    names: _Names
    queries: list[_Query]

    def is_locked(self) -> bool:
        for query in self.queries:
            # On a pool each query is a transaction of its own, and its lock ends with it.
            is_kept = (
                query.runs_on is None
                or _kind(query.runs_on, self.names) is not _Kind.POOL
            )
            if is_kept and any(
                _locks(tokens)
                for text in query.texts
                for tokens in _statements(text.text)
            ):
                return True
        for node in self.names.nodes:
            match node:
                case ast.Call(func=func) if name := last_name(func):
                    parts = words(name)
                    if (
                        parts[0] == "lock"
                        or parts[-1] == "lock"
                        or parts[-2:] == ["for", "update"]
                    ):
                        return True
                case ast.withitem(context_expr=held) if (
                    words(last_name(held) or "_")[-1] == "lock"
                ):
                    return True
                case ast.Constant(value=str(text)) if text.upper().replace(
                    "_", " "
                ) in {
                    "SERIALIZABLE",
                    "REPEATABLE READ",
                }:
                    return True
        return False

    def written(self, query: _Query) -> Iterator[tuple[ast.expr, str]]:
        """Gives each value that an UPDATE writes as it is, with its column."""
        for text in query.texts:
            for tokens in _statements(text.text):
                for write in _writes(tokens):
                    if write.is_update:
                        yield from self._sets(query, text, tokens, write.rest)

    def _sets(
        self, query: _Query, text: _Text, tokens: list[_Token], rest: list[_Token]
    ) -> Iterator[tuple[ast.expr, str]]:
        depth = rest[0].depth
        where = next(
            (
                i
                for i, one in enumerate(rest)
                if one.depth == depth and one.is_word("WHERE")
            ),
            len(rest),
        )
        asked = {
            one.text
            for i, one in enumerate(rest)
            if i > where
            and one.kind in {"word", "name"}
            and _at(rest, i + 1).is_sign(*_COMPARES)
        }
        if any(_SAME_ROW.fullmatch(name) for name in asked):
            return
        same = {
            one.text
            for i, one in enumerate(rest)
            if i > where and _at(rest, i + 1).is_sign("=") and one.is_name()
        }
        starts = [0] + [
            i
            for i, one in enumerate(rest[:where])
            if one.depth == depth and one.is_sign(",")
        ]
        for start, end in zip(starts, [*starts[1:], where], strict=True):
            part = rest[start + 1 : end]
            at = next((i for i, one in enumerate(part) if one.is_sign("=")), 0)
            column = _at(part, at - 1).text
            # `balance = balance - $1` counts on what is there by then.
            if (
                at == 0
                or column in same
                or _VERSION.match(column)
                or any(one.text == column for one in part[at:])
            ):
                continue
            for one in part[at:]:
                if one.kind in {"value", "hole"} and (
                    value := self._value(query, text, tokens, one)
                ):
                    yield value, column.lower()

    def _value(
        self, query: _Query, text: _Text, tokens: list[_Token], token: _Token
    ) -> ast.expr | None:
        """Gives what the code passes for `$1`, `?`, `%s`, `:balance` or a hole of the text."""
        if token.hole >= 0:
            return text.holes[token.hole]
        given = [one for one in query.call.args if one is not query.query]
        if token.text.startswith(":"):
            _, methods = _chain(query.query, self.names.source.imports)
            calls = [query.call, *(call for _, call in methods)]
            named = {one.arg: one.value for call in calls for one in call.keywords}
            for one in map(self._literal, [*given, *named.values()]):
                match one:
                    case ast.Dict(keys=keys, values=values):
                        for key, value in zip(keys, values, strict=True):
                            if isinstance(key, ast.Constant):
                                named[str(key.value)] = value
                    case ast.Call(func=ast.Name(id="dict"), keywords=keywords):
                        named |= {one.arg: one.value for one in keywords}
            return named.get(token.text[1:])
        if token.text[1:].isdigit():
            at = int(token.text[1:]) - 1
        else:
            at = next(
                i
                for i, one in enumerate(t for t in tokens if t.text == token.text)
                if one is token
            )
        if not token.text.startswith("$"):
            first = self._literal(given[0]) if given else None
            if isinstance(first, ast.Tuple | ast.List):
                given = first.elts
        return given[at] if at < len(given) else None

    def _literal(self, node: ast.expr) -> ast.expr:
        """Gives the tuple or the dict that a name holds."""
        held = self.names.reach(node.id, node) if isinstance(node, ast.Name) else []
        return held[-1].value if held else node

    def written_by_orm(self) -> Iterator[tuple[ast.expr, str]]:
        """Gives the values of `update(Account).where(...).values(balance=...)`."""
        imports = self.names.source.imports
        parents = {
            child: parent
            for parent in self.names.nodes
            for child in ast.iter_child_nodes(parent)
        }
        for node in self.names.nodes:
            if not isinstance(node, ast.Call) or last_name(node.func) != "values":
                continue
            outer: ast.expr = node
            while (
                isinstance(attr := parents.get(outer), ast.Attribute)
                and isinstance(call := parents.get(attr), ast.Call)
                and call.func is attr
            ):
                outer = call
            root, methods = _chain(outer, imports)
            # Follow `stmt = update(...).values(...); stmt = stmt.where(...)`.
            assigned_to = parents.get(outer)
            if isinstance(assigned_to, ast.Assign) and len(assigned_to.targets) == 1:
                if key := _key(assigned_to.targets[0]):
                    for given in self.names.given.get(key, []):
                        if given.how is _How.ADDS:
                            methods.extend(_chain(given.value, imports)[1])
            elif isinstance(assigned_to, ast.AnnAssign):
                if key := _key(assigned_to.target):
                    for given in self.names.given.get(key, []):
                        if given.how is _How.ADDS:
                            methods.extend(_chain(given.value, imports)[1])
            name = full_name(root.func, imports) if isinstance(root, ast.Call) else None
            if not name or not name.startswith(_ORMS) or not name.endswith(".update"):
                continue
            asked = {
                (last_name(side) or "").upper()
                for method, call in methods
                if method in _FILTERS
                for part in ast.walk(call)
                if isinstance(part, ast.Compare)
                for side in (part.left, *part.comparators)
            }
            if any(_SAME_ROW.fullmatch(one) for one in asked):
                continue
            pairs = [(one.arg, one.value) for one in node.keywords]
            for one in node.args:
                if isinstance(one, ast.Dict):
                    pairs += [
                        (
                            str(key.value)
                            if isinstance(key, ast.Constant)
                            else last_name(key)
                            if key
                            else None,
                            value,
                        )
                        for key, value in zip(one.keys, one.values, strict=True)
                    ]
            for column, value in pairs:
                if (
                    column
                    and column.upper() not in asked
                    and not _VERSION.match(column.upper())
                ):
                    yield value, column

    def counts_on(
        self, node: ast.expr, column: str, seen: frozenset[int] = frozenset()
    ) -> bool:
        """Says whether a value is what was read with something added or taken away: `balance - amount`."""
        node = _awaited(node)
        match node:
            case ast.BinOp(op=ast.Add() | ast.Sub(), left=left, right=right):
                if _is_no_number(left) or _is_no_number(right):
                    return False
                return any(
                    self._is_read(one, column) or self.counts_on(one, column, seen)
                    for one in (left, right)
                )
            case ast.Call(func=func, args=given) if last_name(func) in _NUMBERS:
                return any(self.counts_on(one, column, seen) for one in given)
            case ast.IfExp(body=body, orelse=other):
                return self.counts_on(body, column, seen) or self.counts_on(
                    other, column, seen
                )
        key = _key(node)
        for given in self.names.reach(key, node) if key else []:
            if id(given.value) in seen:
                continue
            # `balance -= amount`
            if isinstance(given.node, ast.AugAssign):
                is_sum = isinstance(
                    given.node.op, ast.Add | ast.Sub
                ) and not _is_no_number(given.value)
                if is_sum and self._is_read(given.node.target, column):
                    return True
            elif self.counts_on(given.value, column, seen | {id(given.value)}):
                return True
        return False

    def _is_read(self, node: ast.expr, column: str) -> bool:
        """Says whether this is the column of a row that a query read: `row["balance"]`, or `balance`."""
        node = _awaited(node)
        match node:
            case (
                ast.Attribute(value=row, attr=name)
                | ast.Subscript(value=row, slice=ast.Constant(value=str(name)))
            ):
                return name == column and self._is_row(row, None, frozenset())
            case ast.Call(func=func, args=[one, *_]) if last_name(func) in _NUMBERS:
                return self._is_read(one, column)
            # `balance or 0`
            case ast.BoolOp(values=[one, *_]):
                return self._is_read(one, column)
            case ast.Name(id=key):
                return any(
                    self._is_row(given.value, column, frozenset())
                    or (given.how is _How.IS and self._is_field(given.value, column))
                    for given in self.names.reach(key, node)
                )
            case _:
                return self._is_row(node, column, frozenset())

    def _is_field(self, node: ast.expr, column: str) -> bool:
        """`balance = row["balance"]`"""
        return not isinstance(_awaited(node), ast.Name) and self._is_read(node, column)

    def _is_row(self, node: ast.expr, column: str | None, seen: frozenset[int]) -> bool:
        """Says whether this comes from a query that reads the column, or that reads anything for no column."""
        node = _awaited(node)
        match node:
            case ast.Call():
                query = next((one for one in self.queries if one.call is node), None)
                if query and query.texts:
                    return any(_selects(text.text, column) for text in query.texts)
                if query and self._is_orm_select(query.query, column):
                    return True
                if not isinstance(node.func, ast.Attribute):
                    return last_name(node.func) in _NUMBERS and any(
                        self._is_row(one, column, seen) for one in node.args[:1]
                    )
                owner = node.func.value
                if node.func.attr in _ROWS:
                    # `session.get(Account, id)`
                    is_get = node.func.attr == "get" and len(node.args) > 1
                    if (
                        is_get
                        and column is None
                        and _kind(owner, self.names) is _Kind.SESSION
                    ):
                        return True
                    return self._ran_on(owner, node, column) or self._is_row(
                        owner, column, seen
                    )
                return False
            case ast.Subscript(value=owner):
                return self._is_row(owner, column, seen)
            case ast.Name(id=key):
                return any(
                    self._is_row(given.value, column, seen | {id(given.value)})
                    for given in self.names.reach(key, node)
                    if id(given.value) not in seen
                )
            case _:
                return False

    def _ran_on(self, cursor: ast.expr, use: ast.expr, column: str | None) -> bool:
        """Says whether the last query on a cursor reads the column: `cur.execute(...)`, then `cur.fetchone()`."""
        key = _key(cursor)
        ran = [
            one
            for one in self.queries
            if key
            and one.runs_on
            and _key(one.runs_on) == key
            and _end(one.call) <= _start(use)
        ]
        return bool(ran) and any(_selects(text.text, column) for text in ran[-1].texts)

    def _is_orm_select(self, node: ast.expr, column: str | None) -> bool:
        imports = self.names.source.imports
        root, _ = _chain(node, imports)
        if isinstance(root, ast.Name):
            held = self.names.reach(root.id, root)
            root = _chain(held[0].value, imports)[0] if held else root
        if not isinstance(root, ast.Call):
            return False
        name = full_name(root.func, imports) or ""
        is_select = name.startswith(_ORMS) and name.endswith(".select")
        return is_select and (
            column is None or any(last_name(one) == column for one in root.args)
        )


def _is_no_number(node: ast.expr) -> bool:
    """A text grows with + too, and a time that moves on is no count."""
    match node:
        case (
            ast.Constant(value=str())
            | ast.JoinedStr()
            | ast.TemplateStr()
            | ast.List()
            | ast.Dict()
        ):
            return True
        case ast.Call(func=func):
            return last_name(func) in {"timedelta", "relativedelta", "str"}
        case ast.BinOp(left=left, right=right):
            return _is_no_number(left) or _is_no_number(right)
        case _:
            return False


def _selects(text: str, column: str | None) -> bool:
    """Says whether a query reads a column."""
    for tokens in _statements(text):
        if not tokens[0].is_word("SELECT", "WITH"):
            continue
        end = next(
            (
                i
                for i, one in enumerate(tokens)
                if one.is_word("FROM") and one.depth == 0
            ),
            len(tokens),
        )
        if column is None or any(
            one.text in {column.upper(), "*"} for one in tokens[:end]
        ):
            return True
    return False


# ---------------------------------------------------------------------------------------------------------
# transaction-handle
# ---------------------------------------------------------------------------------------------------------

_TRANSACTION = re.compile(r"transaction|begin|tx|trx|txn", re.IGNORECASE)
_TX_WORDS = frozenset({"tx", "trx", "txn"})
# The names of the calls that open a transaction, without their underscores.
_OPENS = frozenset({
    "tx", "intx", "exectx", "withtx", "runintx", "transact", "inreadtx", "inwritetx", "withreadtx", "withwritetx",
    "transaction", "intransaction", "withtransaction", "runtransaction", "runintransaction", "starttransaction",
    "opentransaction", "newtransaction",
})  # fmt: skip
# They take another connection, or open another transaction.
_TAKES = frozenset(
    {"acquire", "connect", "connection", "getconn", "begin", "transaction"}
)
_SESSION_WRITES = frozenset({"add", "add_all", "merge", "flush", "get"})
# They say something about a handle, and run nothing on it.
_ASKS = frozenset({
    "isinstance", "id", "repr", "str", "type", "print", "len", "hasattr", "getattr", "bool", "cast", "debug", "info",
    "warning", "error", "exception", "critical", "log",
})  # fmt: skip
# What they start runs beside the transaction, and must not share its connection.
_LATER = frozenset({
    "create_task", "ensure_future", "add_task", "start_soon", "submit", "gather", "spawn", "run_in_executor",
})  # fmt: skip
_ENDS = frozenset({"commit", "rollback", "close", "start", "is_active"})


def _opens(name: str | None) -> bool:
    squeezed = (name or "").lower().replace("_", "")
    return squeezed in _OPENS or squeezed.startswith("begin")


def _is_tx(name: str) -> bool:
    return words(name)[-1] in _TX_WORDS | {"transaction"}


def _transaction_handle(source: Source) -> Iterator[Report]:
    if source.is_test or not _TRANSACTION.search(source.text):
        return
    for names in _all_names(source):
        opened = [
            _in_block(node, names)
            for node in names.nodes
            if isinstance(node, ast.With | ast.AsyncWith)
        ]
        for one in [*opened, _in_callback(names)]:
            if one:
                for place in one.outside():
                    yield source.at(
                        place,
                        f"{_key(place) or 'this'} runs outside the transaction, so a rollback doesn't undo it, and it "
                        "can wait forever for a second connection: "
                        + (
                            f"use {one.handle}"
                            if one.handle
                            else "use the handle of the transaction"
                        ),
                    )


def _in_callback(names: _Names) -> _Transaction | None:
    """A function that gets a transaction and runs queries on it: `async def add_user(tx): ...`."""
    if isinstance(names.scope, ast.Module):
        return None
    handle = next((one for one in names.parameters if _is_tx(one)), None)
    is_handle = handle is not None and any(
        isinstance(node, ast.Call)
        and isinstance(node.func, ast.Attribute)
        and node.func.attr in _RUNS | _SESSION_WRITES
        and _key(node.func.value) == handle
        for node in names.nodes
    )
    return (
        _Transaction(names, list(names.scope.body), handle, set(), None)
        if is_handle
        else None
    )


def _in_block(block: ast.With | ast.AsyncWith, names: _Names) -> _Transaction | None:
    """The body of `with engine.begin() as tx:`, and what stands after it in the same `with`."""
    for i, item in enumerate(block.items):
        call = _awaited(item.context_expr)
        if not isinstance(call, ast.Call):
            continue
        handle = _key(item.optional_vars) if item.optional_vars else None
        is_opening = _opens(last_name(call.func))
        if not is_opening and (
            handle is None
            or words(handle)[-1] not in _TX_WORDS
            or last_name(call.func) == "atomic"
        ):
            continue
        body = [*(one.context_expr for one in block.items[i + 1 :]), *block.body]
        found = _Transaction(names, body, handle, set(), None)
        owner = (
            call.func.value
            if isinstance(call.func, ast.Attribute) and is_opening
            else None
        )
        # `with_tx(store)` opens it on what it gets.
        if owner is None and call.args:
            owner = call.args[0]
        key = _key(owner) if owner else None
        if owner is None or key is None or key in {"self", "cls"}:
            return found
        kind = _kind(owner, names)
        is_pool = kind is _Kind.POOL or (
            kind in {_Kind.DATABASE, None} and found.uses_handle()
        )
        if handle is not None and is_pool:
            found.outer = key
        else:
            found.inside.add(key)
        return found
    return None


@dataclass(slots=True)
class _Transaction:
    """The code that runs in a transaction."""

    names: _Names
    body: Sequence[ast.AST]
    # What it is called there, or None where the library keeps it: `with session.begin():`.
    handle: str | None
    # The handles that run in it too: the `conn` of `with conn.transaction():`.
    inside: set[str]
    # The handle that it was opened on.
    outer: str | None

    def nodes(self) -> Iterator[ast.AST]:
        """Gives what runs in the transaction, without the functions that are only defined there."""
        left = list(reversed(self.body))
        while left:
            node = left.pop()
            if isinstance(node, ast.FunctionDef | ast.AsyncFunctionDef):
                continue
            if isinstance(node, ast.Call) and last_name(node.func) in _LATER:
                continue
            yield node
            left.extend(reversed(list(ast.iter_child_nodes(node))))

    def uses_handle(self) -> bool:
        """Says whether the code runs a query on the handle, and doesn't only commit it."""
        nodes = list(self.nodes())
        ends = {
            id(node.value)
            for node in nodes
            if isinstance(node, ast.Attribute) and node.attr in _ENDS
        }
        return any(
            isinstance(node, ast.Name)
            and node.id == self.handle
            and id(node) not in ends
            for node in nodes
        )

    def outside(self) -> Iterator[ast.expr]:
        """Gives each handle from outside the transaction that something runs on."""
        for node in self.nodes():
            if not isinstance(node, ast.Call):
                continue
            name = last_name(node.func)
            if isinstance(node.func, ast.Attribute):
                owner = node.func.value
                kind = self._outer_kind(owner)
                is_session = kind is _Kind.SESSION and name in _SESSION_WRITES
                if (kind and (name in _RUNS or name in _TAKES)) or is_session:
                    yield owner
            # `bind(pool, tx)` gets the transaction too, and runs on that.
            if name in _ASKS or any(
                _key(part) in {self.handle, *self.inside} - {None}
                for part in ast.walk(node)
            ):
                continue
            for given in (*node.args, *(one.value for one in node.keywords)):
                # A `session` that a function gets can be one of HTTP.
                if self._outer_kind(given) not in {None, _Kind.SESSION}:
                    yield given

    def _outer_kind(self, node: ast.expr) -> _Kind | None:
        """Gives the kind of a handle from outside the transaction, and None for anything else."""
        node = self._source(_awaited(node))
        if isinstance(node, ast.Call):
            kind = (
                _kind(node, self.names) if not node.args and not node.keywords else None
            )
            return kind if kind is _Kind.POOL else None
        key = _key(node)
        root = key.partition(".")[0] if key else None
        if key is None or key in self.inside or root == self.handle:
            return None
        if key == self.outer:
            return _kind(node, self.names) or _Kind.DATABASE
        is_ours = root in self.names.parameters and root not in {"self", "cls"}
        if (
            isinstance(self.names.scope, ast.FunctionDef | ast.AsyncFunctionDef)
            and self._is_callback()
            and is_ours
        ):
            return None
        # `db` of `with db.session.begin():`
        if any(one.startswith(f"{key}.") for one in self.inside):
            return None
        kind = _kind(node, self.names)
        if kind in {_Kind.POOL, _Kind.DATABASE}:
            return kind
        # A connection may be the one that the transaction runs on, unless a pool gave another for it.
        return (
            kind
            if self.outer
            and kind
            in {
                _Kind.CONNECTION,
                _Kind.BORROWED,
                _Kind.ROLLED_BACK,
                _Kind.SESSION,
            }
            else None
        )

    def _is_callback(self) -> bool:
        return self.handle in self.names.parameters

    def _source(self, node: ast.expr) -> ast.expr:
        """Follows another name of a handle, and gives None's place to what the block itself made."""
        seen: set[int] = set()
        while (key := _key(node)) and (held := self.names.reach(key, node)):
            value = _awaited(held[-1].value)
            if id(value) in seen:
                break
            seen.add(id(value))
            if _key(value) is not None:
                node = value
                continue
            is_made_here = self.body and _start(value) >= _place(self.body[0])
            return ast.Constant(None) if is_made_here else node
        return node


def _place(node: ast.AST) -> _Place:
    return (
        (node.lineno, node.col_offset)
        if isinstance(node, ast.expr | ast.stmt)
        else (0, 0)
    )


# ---------------------------------------------------------------------------------------------------------
# dead-session
# ---------------------------------------------------------------------------------------------------------

type _Try = ast.Try | ast.TryStar

# The libraries whose transaction an error ends, and how each makes a savepoint.
_SAVEPOINTS = {
    "sqlalchemy": "begin_nested()", "sqlmodel": "begin_nested()", "psycopg": "transaction()", "psycopg2": "a SAVEPOINT",
    "asyncpg": "transaction()", "django": "a transaction.atomic() of its own",
}  # fmt: skip
_ALCHEMY = frozenset({"sqlalchemy", "sqlmodel"})
_HAS_FLUSH = frozenset({_Kind.SESSION, _Kind.DATABASE})
_PSYCOPG = frozenset({"psycopg", "psycopg2"})
_DB_ERRORS = frozenset({
    "IntegrityError", "DBAPIError", "DatabaseError", "DataError", "OperationalError", "ProgrammingError",
    "StatementError", "StaleDataError", "SQLAlchemyError", "PostgresError", "UniqueViolation", "UniqueViolationError",
    "ForeignKeyViolation", "ForeignKeyViolationError", "CheckViolation", "CheckViolationError", "NotNullViolation",
    "NotNullViolationError", "ExclusionViolation", "ExclusionViolationError",
})  # fmt: skip
_DB_ERROR = re.compile(rf"\b(?:{'|'.join(sorted(_DB_ERRORS))}|psycopg2?\.Error)\b")
# What can fail. A `get` is left out: a cache, a dict and the session of a web framework have one too.
_FAILS = (_RUNS - {"cursor"}) | {
    "flush", "commit", "bulk_save_objects", "bulk_insert_mappings", "bulk_update_mappings",
}  # fmt: skip
_USES = _FAILS | {"get", "get_one", "merge", "refresh", "begin_nested"}
_FLUSHES = frozenset({"commit", "flush"})
_RESETS = frozenset({"close", "aclose", "reset", "invalidate", "remove"})
_ROLLBACK = re.compile(r"\s*rollback\b", re.IGNORECASE)
# What the next flush writes.
_WRITES_LATER = frozenset({"add", "add_all", "delete", "merge"})
# What ends with its block, a savepoint or the whole transaction. `start_transaction` of a tracer is another thing.
_SAVES = frozenset({"nested", "savepoint", "atomic"})
_BEGINS = frozenset({"begin", "transaction", "in_transaction"})
# They give a part of the same session or connection, and its rollback is that of the whole.
_GIVES_PART = frozenset({
    "begin", "begin_nested", "transaction", "get_transaction", "get_nested_transaction", "connection", "cursor",
})  # fmt: skip
# In these an error undoes only its statement, and the transaction goes on.
_GOES_ON = r"(?:sqlite|mysql|mariadb|mssql|oracle)(?:\+\w+)?"
_GOES_ON_NAME = re.compile(_GOES_ON)
_GOES_ON_ADDRESS = re.compile(rf"{_GOES_ON}:.*", re.DOTALL)
_MAKES_ENGINE = frozenset({"create_engine", "create_async_engine"})
# What SQLAlchemy calls the name of a database: `engine.dialect.name`, `url.drivername`.
_DIALECTS = frozenset({"drivername", "get_backend_name"})
# The methods of a manager of Django that run at once. A queryset waits until someone reads it.
_MANAGER_RUNS = frozenset({
    "get", "first", "last", "earliest", "latest", "exists", "count", "aggregate", "in_bulk", "create", "bulk_create",
    "bulk_update", "update", "delete", "get_or_create", "update_or_create",
})  # fmt: skip
_SAVE_OPTIONS = frozenset({"force_insert", "force_update", "update_fields"})


@dataclass(frozen=True, slots=True)
class _File:
    """Which database a file is for, and the functions that a handler can call."""

    # It opens a database that goes on after an error, or asks whether it has one.
    goes_on: bool
    functions: dict[str, _Names]
    # What stands beside each method in its class.
    methods: dict[int, dict[str, _Names]]


def _dead_session(source: Source) -> Iterator[Report]:
    if source.is_test or not _DB_ERROR.search(source.text):
        return
    file = _read_file(source)
    for names in _all_names(source):
        for node in names.nodes:
            if not isinstance(node, ast.Try | ast.TryStar):
                continue
            for handler in node.handlers:
                library = _caught_library(handler, source.imports)
                if library is None:
                    continue
                use = (
                    _django_use(node, handler, names)
                    if library == "django"
                    else _session_use(node, handler, library, names, file)
                )
                if use:
                    yield source.at(
                        use,
                        "the error that is caught here ended the transaction, so this fails too: "
                        f"put the statement before it in {_SAVEPOINTS[library]}, or roll back first",
                    )


def _read_file(source: Source) -> _File:
    named = {id(names.scope): names for names in _all_names(source)}

    def functions(body: list[ast.stmt]) -> dict[str, _Names]:
        return {
            node.name: named[id(node)]
            for node in body
            if isinstance(node, ast.FunctionDef | ast.AsyncFunctionDef)
        }

    methods: dict[int, dict[str, _Names]] = {}
    for node in every_node(source.tree):
        if isinstance(node, ast.ClassDef):
            beside = functions(node.body)
            methods |= {id(one.scope): beside for one in beside.values()}
    goes_on = any(
        _goes_on(node, names) for names in named.values() for node in names.nodes
    )
    return _File(goes_on, functions(source.tree.body), methods)


def _origin(
    left: list[str], places: Iterable[_Names]
) -> tuple[set[str], list[ast.expr]]:
    """Gives these names and what they hold, then the names in that and so on: `Session(engine)`, `create_engine(URL)`."""
    keys: set[str] = set()
    values: list[ast.expr] = []
    places = [*places]
    while left:
        key = left.pop()
        if key in keys:
            continue
        keys.add(key)
        for place in places:
            for given in place.given.get(key, []):
                values.append(given.value)
                left += _keys_in(given.value)
    return keys, values


def _keys_in(node: ast.expr) -> list[str]:
    return [key for part in ast.walk(node) if (key := _key(part))]


def _goes_on(node: ast.AST, names: _Names) -> bool:
    """Says whether this opens a database that goes on after an error, or asks whether it is one.

    The word alone says nothing: `price_source = "oracle"`.
    """
    match node:
        case ast.Call(func=func) if last_name(func) in _MAKES_ENGINE:
            url = [
                *node.args[:1],
                *(one.value for one in node.keywords if one.arg == "url"),
            ]
            keys = [key for one in url for key in _keys_in(one)]
            _, held = _origin(keys, [names, names.module or names])
            for part in (part for one in [*url, *held] for part in ast.walk(one)):
                match part:
                    case ast.Constant(value=str(text)) if _GOES_ON_ADDRESS.fullmatch(
                        text
                    ):
                        return True
                    # `URL.create("mysql+pymysql", host=host)`
                    case ast.Call(func=ast.Attribute(attr="create")) if _has_name(part):
                        return True
            return False
        case ast.Compare():
            return _has_name(node) and any(
                name in _DIALECTS or "dialect" in words(name)
                for part in ast.walk(node)
                if isinstance(part, ast.Name | ast.Attribute)
                and (name := last_name(part))
            )
        case _:
            return False


def _has_name(node: ast.expr) -> bool:
    return any(
        isinstance(part, ast.Constant)
        and isinstance(part.value, str)
        and _GOES_ON_NAME.fullmatch(part.value)
        for part in ast.walk(node)
    )


def _has_autocommit(handle: str, names: _Names, file: _File) -> bool:
    """Says whether the code sets this connection, or the engine that it comes from, to commit each statement."""
    module = names.module or names
    beside = file.methods.get(id(names.scope), {}) if handle.startswith("self.") else {}
    places = [names, *beside.values(), module]
    keys, values = _origin([handle], places)
    if any(_commits_itself(ast.walk(value)) for value in values) or any(
        _turns_on_autocommit(node, keys, place)
        for place in places
        for node in place.nodes
    ):
        return True
    if any(_opens_database(value) for value in values):
        return False
    # Nothing here shows its engine, so it can be any one of the module.
    engines = [
        given.value
        for held in module.given.values()
        for given in held
        if _opens_database(given.value)
    ]
    return bool(engines) and all(_commits_itself(ast.walk(one)) for one in engines)


def _opens_database(node: ast.expr) -> bool:
    return any(
        isinstance(part, ast.Call) and last_name(part.func) in _MAKES_POOL | {"connect"}
        for part in ast.walk(node)
    )


def _turns_on_autocommit(node: ast.AST, keys: set[str], names: _Names) -> bool:
    """Says whether this sets one of these connections: `conn.autocommit = True`, `conn.set_autocommit(True)`."""
    match node:
        case ast.Assign(targets=[ast.Attribute(value=owner, attr="autocommit")]):
            pass
        # An engine gives back another one, and stays as it is.
        case ast.Call(func=ast.Attribute(value=owner, attr=name)) if (
            name != "execution_options" or _kind(owner, names) is not _Kind.POOL
        ):
            pass
        case _:
            return False
    # `sa.create_engine(...)` is a call of the library, and sets nothing on a connection that it also made.
    library = (full_name(owner, names.source.imports) or "").partition(".")[0]
    return (
        _key(owner) in keys
        and library not in _SAVEPOINTS
        and _commits_itself(ast.walk(node))
    )


def _caught_library(handler: ast.ExceptHandler, imports: dict[str, str]) -> str | None:
    """Gives `sqlalchemy` for a handler of `sa.exc.IntegrityError`, and None for an error that ends no transaction."""
    caught = (
        handler.type.elts if isinstance(handler.type, ast.Tuple) else [handler.type]
    )
    for one in caught:
        name = full_name(one, imports) if one else None
        library, *_, error = (
            (name or "").split(".") if name and "." in name else ("", "")
        )
        if library in _SAVEPOINTS and (
            error in _DB_ERRORS or (library in _PSYCOPG and error == "Error")
        ):
            return library
    return None


def _session_use(
    block: _Try, handler: ast.ExceptHandler, library: str, names: _Names, file: _File
) -> ast.expr | None:
    """Gives the first place of a handler that runs on the session or the connection whose statement failed."""
    ran: list[tuple[ast.Call, str, str, _Kind]] = []
    for node in own_nodes(block):
        match node:
            case ast.Call(func=ast.Attribute(value=owner, attr=name)) if name in _FAILS:
                handle = _runs_on(owner, names)
                kind = _kind(owner, names)
                # A commit that fails ends the transaction of a connection.
                if handle and kind and (name not in _FLUSHES or kind in _HAS_FLUSH):
                    ran.append((node, handle, name, kind))
    # Nobody can say which of two sessions failed.
    if len({handle for _, handle, _, _ in ran}) != 1:
        return None
    handle = ran[0][1]
    undone = _Dead(handle, names, is_flushed=False, file=file).undone(block)
    left = [(name, kind) for node, _, name, kind in ran if id(node) not in undone]
    is_flushed = all(name in _FLUSHES for name, _ in left)
    if not left or (is_flushed and _is_all_undone(block, handle, names, undone)):
        return None
    commits_itself = _has_autocommit(handle, names, file)
    if not all(
        _stays_dead(
            handle,
            name,
            kind,
            library,
            _items_around(block, names),
            goes_on=file.goes_on,
            commits_itself=commits_itself,
        )
        for name, kind in left
    ):
        return None
    return next(_Dead(handle, names, is_flushed, file).uses(handler), None)


def _is_all_undone(block: _Try, handle: str, names: _Names, undone: set[int]) -> bool:
    """Says whether all that a `try` adds to a session is in what undoes it, so a commit after that writes nothing more."""
    added = [
        id(node) in undone
        for node in own_nodes(block)
        if isinstance(node, ast.Call)
        and isinstance(node.func, ast.Attribute)
        and node.func.attr in _WRITES_LATER | _FAILS - _FLUSHES
        and _runs_on(node.func.value, names) == handle
    ]
    return bool(added) and all(added)


def _runs_on(node: ast.expr, names: _Names) -> str | None:
    """Gives the name of a session or a connection, and that of its connection for a cursor."""
    key = _key(node)
    for given in reversed(names.reach(key, node) if key else []):
        match _awaited(given.value):
            case ast.Call(func=ast.Attribute(value=owner, attr="cursor")):
                return _key(owner)
    return key


def _items_around(block: _Try, names: _Names) -> Iterator[ast.withitem]:
    for node in names.nodes:
        if isinstance(node, ast.With | ast.AsyncWith) and block in own_nodes(node):
            yield from node.items


def _stays_dead(
    handle: str,
    name: str,
    kind: _Kind,
    library: str,
    around: Iterable[ast.withitem],
    *,
    goes_on: bool,
    commits_itself: bool,
) -> bool:
    """Says whether an error of this statement ends a transaction that nobody closes."""
    # A flush that fails leaves the session dead on every database.
    if name in _FLUSHES:
        return library in _ALCHEMY
    # A query on a pool, or on a `db` that wraps one, can have a transaction of its own.
    if kind in {_Kind.POOL, _Kind.DATABASE} or (library in _ALCHEMY and goes_on):
        return False
    if library != "asyncpg" and not commits_itself:
        return True
    # asyncpg, and a connection in autocommit, have one only where the code opens it.
    return kind is _Kind.TRANSACTION or any(
        isinstance(opened := _awaited(item.context_expr), ast.Call)
        and _opens(last_name(opened.func))
        and isinstance(opened.func, ast.Attribute)
        and handle
        in {
            _key(opened.func.value),
            _key(item.optional_vars) if item.optional_vars else None,
        }
        for item in around
    )


def _undone(
    block: _Try, handle: str | None, undoes: Callable[[_Try], bool]
) -> set[int]:
    """Gives what runs in a `with` or an inner `try` that takes its error back before the outer `try` sees it."""
    found: set[int] = set()
    for node in own_nodes(block):
        if (
            any(_ends_with_block(item, handle) for item in node.items)
            if isinstance(node, ast.With | ast.AsyncWith)
            else isinstance(node, ast.Try | ast.TryStar) and undoes(node)
        ):
            found |= {id(one) for one in own_nodes(node)}
    return found


def _ends_with_block(item: ast.withitem, handle: str | None) -> bool:
    """Says whether what begins here ends with its block: `session.begin_nested()`, `atomic()`, `Session() as session`."""
    opened = _awaited(item.context_expr)
    name = last_name(opened.func if isinstance(opened, ast.Call) else opened) or "_"
    if not _SAVES.isdisjoint(words(name)) or name.strip("_") in _BEGINS:
        return True
    parts = [*ast.walk(opened), item.optional_vars or opened]
    return name not in {"cursor", "no_autoflush"} and any(
        handle is not None and _key(part) == handle for part in parts
    )


@dataclass(frozen=True, slots=True)
class _Dead:
    """A session or a connection whose statement failed, as one function names it."""

    handle: str
    names: _Names
    # PostgreSQL ends a failed transaction on COMMIT too, but a session whose flush failed refuses it.
    is_flushed: bool
    # None in a function that the handler calls: the rule looks into that one, and no further.
    file: _File | None

    def undone(self, block: _Try) -> set[int]:
        """Gives what runs in a `try` and can't leave the session dead, because something around it takes its error back."""
        return _undone(block, self.handle, self._undoes)

    def _undoes(self, inner: _Try) -> bool:
        return any(
            found is None for one in inner.handlers for found in self.uses(one)
        ) or any(self._ends(node) for one in inner.finalbody for node in ast.walk(one))

    def uses(self, scope: Block) -> Iterator[ast.expr | None]:
        """Gives each place that runs on it, and None for one that rolls it back, or may."""
        made = {id(given.node) for given in self.names.given.get(self.handle, [])}
        for node in own_nodes(scope):
            if id(node) in made or self._ends(node):
                yield None
            match node:
                # `User.query` of Flask-SQLAlchemy is a query on `db.session`.
                case ast.Attribute(value=ast.Name(id=model), attr="query") if model[
                    :1
                ].isupper() and self.handle.endswith("db.session"):
                    yield node
                case ast.Call():
                    yield from self._call(node)

    def _ends(self, node: ast.AST) -> bool:
        """Says whether this rolls the session back: `session.rollback()`, also as an argument, or SQL."""
        match node:
            case ast.Attribute(value=owner, attr="rollback"):
                return self._is_same(owner)
            case ast.Call(func=ast.Attribute(value=owner, attr=name)) if (
                name in _RESETS
            ):
                return self._is_same(owner)
            case ast.Call():
                query = _query(node, self.names)
                return (
                    query is not None
                    and query.runs_on is not None
                    and _runs_on(query.runs_on, self.names) == self.handle
                    and any(_ROLLBACK.match(one.text) for one in query.texts)
                )
            case _:
                return False

    def _known_as(self, use: ast.expr) -> list[str]:
        """Gives the names of the session: its own, and `self.session` after `session = self.session`."""
        held = [_key(_awaited(one.value)) for one in self.names.reach(self.handle, use)]
        return [self.handle, *(one for one in held if one)]

    def _is_same(self, node: ast.expr, seen: frozenset[int] = frozenset()) -> bool:
        """Says whether this is the session, what holds it, such as `db` of `db.session`, or a transaction of it."""
        node = _awaited(node)
        if key := _key(node):
            if any(f"{one}.".startswith(f"{key}.") for one in self._known_as(node)):
                return True
            # `nested = session.begin_nested()`
            for given in self.names.reach(key, node):
                value = given.value
                if id(value) not in seen and self._is_same(value, seen | {id(value)}):
                    return True
        match node:
            case ast.Call(func=ast.Attribute(value=owner, attr=name)) if (
                name in _GIVES_PART
            ):
                return self._is_same(owner, seen)
            # `cur.connection`
            case ast.Attribute(value=owner, attr="connection"):
                return _runs_on(owner, self.names) == self.handle
            case _:
                return False

    def _call(self, call: ast.Call) -> Iterator[ast.expr | None]:
        """Looks at a method of the session, at one of what was built from it, and at a function that gets it."""
        name = last_name(call.func) or "_"
        # A function of another file may roll back, unless its name says what it does: `get_by_key`.
        unknown = call if _reads_row(call) else None
        if isinstance(call.func, ast.Attribute):
            owner = call.func.value
            if _runs_on(owner, self.names) == self.handle:
                if name in _USES:
                    yield call if name != "commit" or self.is_flushed else None
                return
            if self._is_built(owner):
                yield unknown
                return
        if name in _ASKS or _builds(name):
            return
        is_own = isinstance(call.func, ast.Attribute) and _key(call.func.value) in {
            "self",
            "cls",
        }
        called = self._function(call, is_own)
        root = self.handle.partition(".")[0]
        of_self = [one for one in self._known_as(call) if one.startswith("self.")]
        if self._is_given(call):
            handle = _parameter(call, called, self.handle) if called else None
        # A class above has the same `self.session`, and a function of this file the same `db.session`.
        elif is_own and of_self:
            handle = of_self[0]
        elif called and _is_global(root, self.names) and _is_global(root, called):
            handle = self.handle
        else:
            return
        if called is None or handle is None:
            yield unknown
            return
        inside = _Dead(handle, called, self.is_flushed, None)
        for found in inside.uses(called.scope):
            yield found and call
            return

    def _function(self, call: ast.Call, is_own: bool) -> _Names | None:
        """Gives the function of this file that a call runs: `undo(session)` or `self.undo()`."""
        name = last_name(call.func) or ""
        if self.file is None:
            return None
        if is_own:
            return self.file.methods.get(id(self.names.scope), {}).get(name)
        return (
            self.file.functions.get(name) if isinstance(call.func, ast.Name) else None
        )

    def _is_given(self, call: ast.Call) -> bool:
        given = (*call.args, *(one.value for one in call.keywords))
        return any(_key(one) == self.handle for one in given)

    def _is_built(self, node: ast.expr) -> bool:
        """Says whether this was built from it: `Payments(session)`, also through a name."""
        key = _key(node)
        held = self.names.reach(key, node) if key else []
        made = _awaited(held[-1].value if held else node)
        return (
            isinstance(made, ast.Call)
            and _builds(last_name(made.func) or "_")
            and self._is_given(made)
        )


def _is_global(name: str, names: _Names) -> bool:
    return name not in names.parameters and name not in names.given


def _builds(name: str) -> bool:
    """Says whether a call only makes something: `Payments(session)`, `Payments.from_session(session)`."""
    return name.lstrip("_")[:1].isupper() or words(name)[0] == "from"


def _reads_row(call: ast.Call) -> bool:
    """Says whether a name leaves no doubt about a query: `find(key)` or `get_by_key(key)`, and not `get_label(pay)`."""
    parts = words(last_name(call.func) or "_")
    return (
        parts[0] in {"get", "find", "fetch"}
        and (len(parts) == 1 or "by" in parts)
        and bool(call.args or call.keywords)
    )


def _parameter(call: ast.Call, called: _Names, handle: str) -> str | None:
    """Gives the name that a function of the file has for what a call gives it."""
    for one in call.keywords:
        if _key(one.value) == handle:
            return one.arg
    places = [one for one in called.parameters if one not in {"self", "cls"}]
    at = [_key(one) for one in call.args].index(handle)
    return places[at] if at < len(places) else None


def _django_use(
    block: _Try, handler: ast.ExceptHandler, names: _Names
) -> ast.expr | None:
    """Gives the first query of a handler inside `atomic()`. Without it, each statement is a transaction of its own."""
    scope = names.scope
    opened = [item.context_expr for item in _items_around(block, names)] + (
        [] if isinstance(scope, ast.Module) else scope.decorator_list
    )
    if not any(last_name(part) == "atomic" for one in opened for part in ast.walk(one)):
        return None
    undone = _undone(
        block,
        None,
        lambda inner: any(
            isinstance(node, ast.Call) and _django_ends(node)
            for one in inner.handlers
            for node in own_nodes(one)
        ),
    )
    failed = [
        node
        for node in own_nodes(block)
        if isinstance(node, ast.Call)
        and id(node) not in undone
        and _django_fails(node, names)
    ]
    if not failed:
        return None
    saved = {_saved(node) for node in failed} - {None}
    for node in own_nodes(handler):
        if isinstance(node, ast.Call):
            if _django_ends(node):
                return None
            if _saved(node) in saved or _django_runs(node, names):
                return node
    return None


def _django_ends(call: ast.Call) -> bool:
    """Says whether this rolls back: `transaction.savepoint_rollback(sid)`, and not `log_rollback(pay)`."""
    name = last_name(call.func)
    return name in {"set_rollback", "savepoint_rollback"} or (
        name == "rollback"
        and isinstance(call.func, ast.Attribute)
        and last_name(call.func.value) in {"transaction", "connection"}
    )


def _saved(call: ast.Call) -> str | None:
    """Gives `pay` of `pay.save()`. A file is saved with a name and its content, and a row without."""
    match call:
        case ast.Call(func=ast.Attribute(value=row, attr="save" | "asave"), args=[]):
            return _key(row)
        case _:
            return None


def _is_from_manager(node: ast.expr) -> bool:
    return any(
        isinstance(part, ast.Attribute) and part.attr.endswith("objects")
        for part in ast.walk(node)
    )


def _django_runs(call: ast.Call, names: _Names) -> bool:
    """Says whether a call runs a query of Django: `User.objects.get(...)`, `user.refresh_from_db()`."""
    name = last_name(call.func) or ""
    match call.func:
        case ast.Attribute(value=owner):
            if name in _RUNS:
                return _kind(owner, names) is _Kind.CONNECTION
            # A workbook has a `save()` too, so the code has to show that this is a row.
            if row := _saved(call):
                return any(one.arg in _SAVE_OPTIONS for one in call.keywords) or any(
                    _is_from_manager(given.value) for given in names.reach(row, owner)
                )
            return name in {"refresh_from_db", "arefresh_from_db"} or (
                _is_from_manager(owner)
                and bool({name, name.removeprefix("a")} & _MANAGER_RUNS)
            )
        case _:
            return name in {"get_object_or_404", "get_list_or_404"}


def _django_fails(call: ast.Call, names: _Names) -> bool:
    """Says whether a call can leave the transaction broken. `get_or_create()` has a savepoint of its own."""
    name = (last_name(call.func) or "").removeprefix("a")
    return name not in {"get_or_create", "update_or_create"} and (
        name in {"create", "bulk_create"}
        or _saved(call) is not None
        or _django_runs(call, names)
    )


RULES: tuple[Rule, ...] = (
    Rule(
        "select-columns", "a query that reads every column of a table", _select_columns
    ),
    Rule("write-needs-where", "an UPDATE or a DELETE of every row", _write_needs_where),
    Rule(
        "transaction-handle",
        "a query on the pool inside a transaction",
        _transaction_handle,
    ),
    Rule("stale-write", "an UPDATE with a number that was read before", _stale_write),
    Rule(
        "pooled-session",
        "a setting or a lock that stays on a connection of the pool",
        _pooled_session,
    ),
    Rule(
        "dead-session",
        "a query on a session whose statement just failed",
        _dead_session,
    ),
)
