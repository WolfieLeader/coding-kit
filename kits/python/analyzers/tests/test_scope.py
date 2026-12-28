import ast

import pytest

from coding_kit import scope


@pytest.mark.parametrize(
    ("code", "imported"),
    [
        ("import random", {"random": "random"}),
        ("import os.path", {"os": "os"}),
        ("import os.path as p", {"p": "os.path"}),
        ("from random import choice as c", {"c": "random.choice"}),
        ("from . import names", {"names": ".names"}),
        ("from ..app import names", {"names": "..app.names"}),
        ("def f():\n    import random", {"random": "random"}),
    ],
)
def test_reads_what_a_name_was_imported_as(code: str, imported: dict[str, str]) -> None:
    assert scope.imports(ast.parse(code)) == imported


@pytest.mark.parametrize(
    ("code", "name"),
    [
        ("c", "random.choice"),
        ("r.a.b", "random.a.b"),
        ("mine.choice", None),
        ("f().a", None),
    ],
)
def test_gives_the_full_name(code: str, name: str | None) -> None:
    node = ast.parse(code, mode="eval").body
    assert scope.full_name(node, {"c": "random.choice", "r": "random"}) == name


@pytest.mark.parametrize(
    ("code", "name"),
    [
        ("token", "token"),
        ("user.token", "token"),
        ("user['token']", "token"),
        ("user[0]", None),
    ],
)
def test_gives_the_last_name(code: str, name: str | None) -> None:
    assert scope.last_name(ast.parse(code, mode="eval").body) == name


def test_gives_each_scope_what_runs_in_it() -> None:
    code = "a\nclass C:\n    b\n    def f(self):\n        c\n        async def g():\n            d\ne\n"
    found = [
        [node.id for node in scope.own_nodes(one) if isinstance(node, ast.Name)]
        for one in scope.scopes(ast.parse(code))
    ]
    assert found == [["a", "b", "e"], ["c"], ["d"]]
