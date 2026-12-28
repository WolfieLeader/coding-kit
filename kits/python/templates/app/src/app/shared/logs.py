"""Logs as JSON, one event on each line, with the secrets taken out."""

import logging
import re
import sys
from collections.abc import Mapping, MutableMapping

import structlog

SECRET = re.compile(
    r"pass(?:word|wd|phrase)|secret|token|authorization|cookie|(?:api|private)[_-]?key",
    re.IGNORECASE,
)


def redact(value: object, key: str = "") -> object:
    """Put stars in place of each value whose key names a secret, however deep."""
    if SECRET.search(key):
        return "***"
    if isinstance(value, Mapping):
        return {name: redact(inner, str(name)) for name, inner in value.items()}
    if isinstance(value, list | tuple):
        return [redact(inner) for inner in value]
    return value


def without_secrets(
    _logger: object, _method: str, event: MutableMapping[str, object]
) -> dict[str, object]:
    # uvicorn says each of its lines a second time, with colors.
    event.pop("color_message", None)
    return {key: redact(value, key) for key, value in event.items()}


def configure(level: str) -> None:
    """Send structlog and the standard library's logs, uvicorn's too, down one path."""
    tracebacks = structlog.processors.ExceptionRenderer(
        # A frame's variables hold whatever the code was working on.
        structlog.tracebacks.ExceptionDictTransformer(show_locals=False)
    )
    shared: list[structlog.typing.Processor] = [
        structlog.contextvars.merge_contextvars,
        structlog.stdlib.add_log_level,
        structlog.stdlib.add_logger_name,
        structlog.processors.TimeStamper(fmt="iso", utc=True),
    ]
    handler = logging.StreamHandler(sys.stdout)
    handler.setFormatter(
        structlog.stdlib.ProcessorFormatter(
            foreign_pre_chain=[*shared, structlog.stdlib.ExtraAdder()],
            processors=[
                structlog.stdlib.ProcessorFormatter.remove_processors_meta,
                tracebacks,
                without_secrets,
                structlog.processors.JSONRenderer(),
            ],
        )
    )
    root = logging.getLogger()
    root.handlers = [handler]
    root.setLevel(level)
    # httpx writes each address at INFO, and an address can hold a token.
    logging.getLogger("httpx").setLevel(logging.WARNING)
    structlog.configure(
        processors=[
            structlog.stdlib.filter_by_level,
            *shared,
            structlog.stdlib.ProcessorFormatter.wrap_for_formatter,
        ],
        logger_factory=structlog.stdlib.LoggerFactory(),
        wrapper_class=structlog.stdlib.BoundLogger,
        cache_logger_on_first_use=False,
    )
