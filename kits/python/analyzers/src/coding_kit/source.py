"""Finds the files to read, and holds what the rules know of one."""

import ast
import io
import os
import re
import stat
import subprocess
import tokenize
import warnings
from collections.abc import Callable, Iterable, Iterator
from dataclasses import dataclass
from pathlib import Path, PurePath

from coding_kit import scope

SUFFIXES = (".py", ".pyi")


@dataclass(frozen=True, slots=True, order=True)
class Report:
    """What a rule says of one place. Lines and columns start at 1."""

    line: int
    column: int
    message: str


@dataclass(frozen=True, slots=True)
class Rule:
    """A rule: its name, which is that of its page in docs, one line for `--help`, and what it does."""

    name: str
    says: str
    check: Callable[[Source], Iterable[Report]]


@dataclass(frozen=True, slots=True)
class Allow:
    """An exception in the code: `# coding-kit: allow[rule] -- reason`."""

    line: int
    column: int
    rule: str | None
    has_reason: bool
    covers: range


class Unreadable(Exception):
    """A file or a folder that the rules can't read."""


@dataclass(frozen=True, slots=True)
class Source:
    """A file that parses."""

    path: str
    text: str
    lines: list[str]
    tree: ast.Module
    imports: dict[str, str]
    allows: list[Allow]
    is_test: bool

    def at(self, node: ast.expr | ast.stmt, message: str) -> Report:
        """Reports the start of a node. `col_offset` counts bytes, and an editor counts characters."""
        before = self.lines[node.lineno - 1].encode()[: node.col_offset]
        return Report(node.lineno, len(before.decode()) + 1, message)


def read(path: str) -> Source:
    """Parses a file, or says why it can't be."""
    try:
        data = Path(path).read_bytes()
        encoding, _ = tokenize.detect_encoding(io.BytesIO(data).readline)
        # The parser takes each line ending for the same one, and so must whoever counts its lines.
        text = io.TextIOWrapper(io.BytesIO(data), encoding).read()
        with warnings.catch_warnings(action="ignore", category=SyntaxWarning):
            tree = ast.parse(text)
        allows = list(_allows(text, tree))
    except OSError as error:
        raise Unreadable(f"{path}: {error.strerror}") from error
    except SyntaxError as error:
        raise Unreadable(
            f"{path}:{error.lineno or 1}:{error.offset or 1}: {error.msg}"
        ) from error
    except (
        LookupError,
        UnicodeDecodeError,
        ValueError,
        RecursionError,
        MemoryError,
        tokenize.TokenError,
    ) as error:
        raise Unreadable(f"{path}: {error or 'nested too deep'}") from error
    return Source(
        path,
        text,
        text.split("\n"),
        tree,
        scope.imports(tree),
        allows,
        is_test_path(path),
    )


_ALLOW = re.compile(r"# coding-kit: allow(?:\[([^\]]*)\])?(?: -- (\S))?")


def _decorated_lines(tree: ast.Module | None) -> dict[int, int]:
    """Maps each decorator line to the line of the `def`/`class` beneath it."""
    if tree is None:
        return {}
    found: dict[int, int] = {}
    for node in ast.walk(tree):
        if (
            isinstance(node, ast.FunctionDef | ast.AsyncFunctionDef | ast.ClassDef)
            and node.decorator_list
        ):
            for dec in node.decorator_list:
                found[dec.lineno] = node.lineno
    return found


def _allows(text: str, tree: ast.Module | None = None) -> Iterator[Allow]:
    """Reads the exceptions. One beside code covers its line, and one above covers what is below it."""
    if "# coding-kit: allow" not in text:
        return
    comments = [
        t
        for t in tokenize.generate_tokens(io.StringIO(text).readline)
        if t.type == tokenize.COMMENT
    ]
    lines = text.split("\n")
    alone = {
        row
        for row, column in (t.start for t in comments)
        if not lines[row - 1][:column].strip()
    }
    decorated = _decorated_lines(tree)
    for comment in comments:
        found = _ALLOW.search(comment.string)
        if not found:
            continue
        line, column = comment.start
        first = last = line
        if line in alone:
            first = last = line + 1
            # Two exceptions for one line stand on two lines above it.
            while last in alone:
                last += 1
            # An exception above decorators reaches the function or class beneath them.
            if last in decorated:
                last = max(last, decorated[last])
        yield Allow(
            line,
            column + found.start() + 1,
            found[1],
            found[2] is not None,
            range(first, last + 1),
        )


def is_test_path(path: str) -> bool:
    """Says whether a file holds tests, whose values are made up."""
    *folders, name = PurePath(path).parts
    stem = name.partition(".")[0]
    return (
        not {"test", "tests"}.isdisjoint(folders)
        or stem in {"conftest", "test", "tests"}
        or stem.startswith("test_")
        or stem.endswith("_test")
    )


def files(target: str) -> list[str]:
    """Gives the Python files below a folder that git doesn't ignore, or the one file that is named.

    A folder named `testdata` holds mistakes on purpose, and is read only when it is the target.
    """
    root = Path(target)
    if root.is_relative_to(Path.cwd()):
        root = root.relative_to(Path.cwd())
    if root.is_file():
        return [root.as_posix()]
    if not root.is_dir():
        raise Unreadable(f"{target}: no such file or folder")
    names = _git_files(root)
    if names is None:
        names = _walk(root)
    paths = [
        root / name
        for name in names
        if name.endswith(SUFFIXES) and "testdata" not in PurePath(name).parts[:-1]
    ]
    found = sorted({path.as_posix() for path in paths if _is_file(path)})
    if not found:
        raise Unreadable(f"{target}: no Python file in it")
    return found


def _is_file(path: Path) -> bool:
    """Leaves out a file that git lists and that is gone. `read` says why one can't be opened."""
    try:
        return stat.S_ISREG(path.stat().st_mode)
    except PermissionError:
        return True
    except OSError:
        return False


def _git_files(root: Path) -> list[str] | None:
    """Gives what git tracks or would add below a folder, or None outside a repository."""
    # A hook names its own repository in these, and the folder may be in another.
    env = {
        key: value
        for key, value in os.environ.items()
        if key not in {"GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE"}
    } | {"LC_ALL": "C"}
    command = ["git", "ls-files", "-z", "--cached", "--others", "--exclude-standard"]
    try:
        done = subprocess.run(
            command, cwd=root, env=env, capture_output=True, check=False
        )
    except OSError:
        return None
    if done.returncode != 0:
        return None
    # git only warns of a folder that it can't open, and lists the others.
    closed = re.search(r"could not open directory .*", os.fsdecode(done.stderr))
    if closed:
        raise Unreadable(f"{root}: {closed[0]}")
    return os.fsdecode(done.stdout).split("\0")


def _refuse(error: OSError) -> None:
    raise Unreadable(f"{error.filename}: {error.strerror}") from error


def _walk(root: Path) -> Iterator[str]:
    """Gives every file below a folder but those of tools, which git would ignore."""
    for folder, folders, names in root.walk(on_error=_refuse):
        folders[:] = [
            name
            for name in folders
            if not name.startswith(".")
            and name not in {"__pycache__", "node_modules", "site-packages", "venv"}
        ]
        yield from ((folder / name).relative_to(root).as_posix() for name in names)
