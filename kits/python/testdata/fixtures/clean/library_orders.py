"""A library: it raises, and logs to a logger that the program sets up."""

import logging
from dataclasses import dataclass, field
from pathlib import Path

__all__ = ["Order", "load"]

logger = logging.getLogger(__name__)


@dataclass(frozen=True, slots=True)
class Order:
    id: int
    tags: list[str] = field(default_factory=list)


def load(path: Path) -> list[Order]:
    """Read one order from each line."""
    logger.debug("reading", extra={"file": str(path)})
    with path.open(encoding="utf-8") as lines:
        return [Order(id=int(line)) for line in lines]
