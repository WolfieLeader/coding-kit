"""Tests: plain asserts, fixtures, a mock from the standard library and a property."""

from collections.abc import Iterator
from pathlib import Path
from unittest import mock

import pytest
from hypothesis import given
from hypothesis import strategies as st
from starlette.testclient import TestClient


@pytest.fixture
def client() -> Iterator[TestClient]:
    with TestClient(object()) as opened:
        yield opened


def test_missing(client: TestClient) -> None:
    assert client.get("/orders/0").status_code == 404


@pytest.mark.parametrize("text", ["", "x"])
def test_number(text: str) -> None:
    with pytest.raises(ValueError, match="invalid literal"):
        int(text)


@given(st.integers())
def test_round_trip(number: int) -> None:
    assert int(str(number)) == number


def test_read() -> None:
    with mock.patch.object(Path, "read_text", return_value="x") as read:
        assert Path("/tmp/orders").read_text(encoding="utf-8") == "x"
    read.assert_called_once()
