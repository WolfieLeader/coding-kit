"""ty checks nothing that has no type, so the profile asks for the types."""

import collections.abc


def total(prices, *, rate: int = 1) -> int:  # want ANN001
    return sum(prices) * rate


def names() -> list:  # want missing-type-argument
    return []


def first(items: collections.abc.Sequence[str]) -> int:
    return items[0]  # want invalid-explicit-return


def label(number: int) -> str:
    return "order " + number  # want unsupported-operator


async def save() -> None:
    return None


async def close() -> None:
    save()  # want unused-awaitable


def ignored(value: int) -> str:
    return value  # ty: ignore  # want blanket-ignore-comment


def hidden(value: int) -> str:
    return value  # type: ignore  # want PGH003
