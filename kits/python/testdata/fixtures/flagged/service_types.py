"""ty checks nothing that has no type, so the profile asks for the types."""

import collections.abc
import enum

from ty_extensions import Top


class State(enum.Enum):
    OPEN = 1
    PAID = 2
    LOST = 3


def total(prices, *, rate: int = 1) -> int:  # want ANN001
    return sum(prices) * rate


def names() -> list:  # want missing-type-argument
    return []


def first(items: collections.abc.Sequence[str]) -> int:
    return items[0]  # want invalid-explicit-return


def label(number: int) -> str:
    return "order " + number  # want unsupported-operator


def report(state: State) -> None:
    match state:  # want non-exhaustive-match
        case State.OPEN | State.PAID:
            label(1)


async def save() -> None:
    return None


async def close() -> None:
    save()  # want unused-coroutine


def ignored(value: int) -> str:
    return value  # ty: ignore  # want blanket-ignore-comment


def hidden(value: int) -> str:
    return value  # type: ignore  # want PGH003


def invoke(fn: Top[collections.abc.Callable[..., object]]) -> None:
    fn()  # want call-to-function-with-unknown-signature
