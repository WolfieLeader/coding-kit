"""Answers what a rule asks of a syntax tree: what a name was imported as, and what a function holds."""

import ast
from collections.abc import Iterator

type Function = ast.FunctionDef | ast.AsyncFunctionDef
type Scope = ast.Module | Function


def imports(tree: ast.Module) -> dict[str, str]:
    """Gives the full name of each imported one: {"c": "random.choice"} for `from random import choice as c`."""
    found: dict[str, str] = {}
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            for alias in node.names:
                # `import a.b` gives the name `a`.
                name = alias.name if alias.asname else alias.name.partition(".")[0]
                found[alias.asname or name] = name
        elif isinstance(node, ast.ImportFrom):
            module = "." * node.level + (f"{node.module}." if node.module else "")
            for alias in node.names:
                found[alias.asname or alias.name] = module + alias.name
    return found


def full_name(node: ast.AST, imported: dict[str, str]) -> str | None:
    """Gives `random.choice` for each way to write it, and None for what starts at no imported name."""
    parts: list[str] = []
    while isinstance(node, ast.Attribute):
        parts.append(node.attr)
        node = node.value
    if not isinstance(node, ast.Name) or node.id not in imported:
        return None
    return ".".join([imported[node.id], *reversed(parts)])


def last_name(node: ast.AST) -> str | None:
    """Gives `token` for `token`, `user.token` and `user["token"]`."""
    match node:
        case (
            ast.Name(id=name)
            | ast.Attribute(attr=name)
            | ast.Subscript(slice=ast.Constant(value=str(name)))
        ):
            return name
        case _:
            return None


def scopes(tree: ast.Module) -> Iterator[Scope]:
    """Gives the module, then each function in it, however deep."""
    yield tree
    for node in ast.walk(tree):
        if isinstance(node, ast.FunctionDef | ast.AsyncFunctionDef):
            yield node


def own_nodes(scope: Scope) -> Iterator[ast.AST]:
    """Gives what runs in a scope, as it is written, without the bodies of the functions in it."""
    left: list[ast.AST] = list(reversed(scope.body))
    while left:
        node = left.pop()
        yield node
        if not isinstance(node, ast.FunctionDef | ast.AsyncFunctionDef):
            left.extend(reversed(list(ast.iter_child_nodes(node))))
