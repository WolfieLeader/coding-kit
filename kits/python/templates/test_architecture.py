"""Which folder may import which, held by a test.

Copy this file to tests/test_architecture.py, set SOURCE and the policy, and run pytest, or
`python tests/test_architecture.py` in a project that has none. It needs no package.

It reads every import of every file: absolute and relative, inside a function, and under
TYPE_CHECKING. An import that is made from a string while the program runs is not seen.
"""

import ast
import sys
from collections.abc import Iterator, Sequence
from pathlib import Path
from typing import NamedTuple

# The folder that holds the packages: `src` in a project with src/app/main.py.
SOURCE = Path(__file__).resolve().parent.parent / "src"


class Edge(NamedTuple):
    """Lets one module import another, and says why."""

    start: str
    end: str
    why: str


# The policy names folders by their path from SOURCE: "app/shared" is that folder, and
# "app/modules/*" is each folder in app/modules.

# The only folders that may hold code, with every folder inside a module, however deep: each one of
# "app/modules/orders/store" is part of app/modules/orders. A folder inside another one of these is
# not: "app/shared/db" needs its own line. An __init__.py with no code in it may be anywhere.
FOLDERS: Sequence[str] = ("app", "app/shared", "app/modules/*")
# Modules import each other only through an edge. Shared code, which is neither a module nor a
# root, imports no module.
MODULES: Sequence[str] = ("app/modules/*",)
# Roots put the modules together, so the files right in them may import each of them.
ROOTS: Sequence[str] = ("app",)
EDGES: Sequence[Edge] = (
    # Edge("app/modules/orders", "app/modules/billing", "An order reserves funds first."),
)


def test_modules_import_each_other_only_through_edges() -> None:
    problems: list[str] = []
    used: set[Edge] = set()
    containers = {
        pattern.removesuffix("/*") for pattern in MODULES if pattern.endswith("/*")
    }
    for file, tree in read_files():
        folder = file.parent.as_posix()
        start = owner(MODULES, folder)
        is_root = owner(ROOTS, folder) == folder
        for line, imported in read_imports(file, tree):
            if imported in containers and not is_root:
                if start:
                    problems.append(
                        f"{file}:{line}: {start} may not import {imported}: "
                        "import from a module through an edge, or move what both need to shared code"
                    )
                else:
                    problems.append(
                        f"{file}:{line}: shared code may not import {imported}: "
                        "pass in what it needs, or move this file into a module"
                    )
                continue
            end = owner(MODULES, imported)
            if end in {"", start}:
                continue
            edge = next((edge for edge in EDGES if edge[:2] == (start, end)), None)
            if edge is not None:
                used.add(edge)
            elif start:
                problems.append(
                    f"{file}:{line}: {start} may not import {end}: "
                    "move what both need to shared code, or add an edge that says why"
                )
            elif not is_root:
                problems.append(
                    f"{file}:{line}: shared code may not import the module {end}: "
                    "pass in what it needs, or move this file into a module"
                )
    for edge in EDGES:
        if not edge.why.strip():
            problems.append(f"the edge from {edge.start} to {edge.end} doesn't say why")
        if edge not in used:
            problems.append(
                f"nothing uses the edge from {edge.start} to {edge.end}: remove it"
            )
    assert not problems, "\n" + "\n".join(problems)


def test_code_is_in_its_folders() -> None:
    folders = {
        file.parent.as_posix()
        for file, tree in read_files()
        # An __init__.py with no code (or only a docstring) may be anywhere.
        if file.name != "__init__.py"
        or len(tree.body) > (ast.get_docstring(tree) is not None)
    }
    problems = [
        f"{folder}: no code may be here: move it, or add the folder to the policy"
        for folder in sorted(folders)
        if owner(FOLDERS, folder) != folder and not owner(MODULES, folder)
    ]
    problems += [
        f'"{pattern}" matches no folder: correct it, or remove it from the policy'
        for pattern in dict.fromkeys((*FOLDERS, *MODULES, *ROOTS))
        if not any(match(pattern, folder) for folder in folders)
    ]
    assert not problems, "\n" + "\n".join(problems)


def read_files() -> Iterator[tuple[Path, ast.Module]]:
    """Yield each Python file, by its path from SOURCE, and what is in it."""
    files = sorted(SOURCE.rglob("*.py"))
    assert files, f"{SOURCE} holds no Python file: correct SOURCE"
    for file in files:
        path = file.relative_to(SOURCE)
        if not any(part.startswith(".") for part in path.parts):
            yield path, ast.parse(file.read_bytes(), str(file))


def read_imports(file: Path, tree: ast.Module) -> Iterator[tuple[int, str]]:
    """Yield the line and the folder or the file of each import from SOURCE."""
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            names = [alias.name for alias in node.names]
        elif isinstance(node, ast.ImportFrom):
            # One dot is the file's own folder, and each more is one folder up.
            above = (
                file.parts[: max(len(file.parts) - node.level, 0)] if node.level else ()
            )
            parent = ".".join([*above, *([node.module] if node.module else [])])
            # `from app.modules import billing` imports the folder app/modules/billing.
            names = [f"{parent}.{alias.name}" for alias in node.names]
        else:
            continue
        for name in names:
            yield node.lineno, name.replace(".", "/")


def owner(patterns: Sequence[str], path: str) -> str:
    """Return the folder that the closest of the patterns gives the path, or ""."""
    return max((match(pattern, path) for pattern in patterns), key=len, default="")


def match(pattern: str, path: str) -> str:
    """Return the folder that the pattern names around the path, or "".

    That is app/modules/orders for app/modules/* and app/modules/orders/store.
    """
    if path == pattern or path.startswith(f"{pattern}/"):
        return pattern
    parent = pattern.removesuffix("*")
    if parent == pattern or not path.startswith(parent):
        return ""
    return parent + path.removeprefix(parent).split("/", 1)[0]


if __name__ == "__main__":
    failed = False
    for test in (
        test_modules_import_each_other_only_through_edges,
        test_code_is_in_its_folders,
    ):
        try:
            test()
        except AssertionError as problem:
            failed = True
            sys.stderr.write(f"{test.__name__}:{problem}\n")
    sys.exit(failed)
