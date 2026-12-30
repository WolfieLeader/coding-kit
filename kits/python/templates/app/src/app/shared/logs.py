"""Logs as JSON, one event on each line, with the secrets taken out."""

import logging
import re
import sys
from collections.abc import Mapping, MutableMapping
from urllib.parse import unquote

import structlog

SECRET = re.compile(
    r"(?i:pass(?:word|wd|phrase)|secret|token|authorization|bearer|cookie"
    r"|(?:api|private|signing|encryption)[_-]?key"
    r"|credit[_-]?card|card[_-]?number)"
    r"|(?:^|[._\- ]|(?<=[a-z]))(?i:jwt|cvv|ssn)(?:$|[._\- ]|(?=[A-Z]))"
)
_BEARER = re.compile(r"\b(Bearer\s+)\S+", re.IGNORECASE)
# A caller picks what is in an address, so none of these may read a letter more than a few times.
# `[^/]` ends each match before the next "//" starts one.
_PASSWORD = re.compile(r"(://[^\s/:]*:)[^\s/]*@")
_CUT_PASSWORD = re.compile(r"(://[^\s/:]*:)[^\s/]*\Z")
# An address inside another one has its marks encoded, some of them twice: `next=%2Fb%3Ftoken%3Dabc`.
# The `:` says how often, and the `@` of the same address is encoded as often: `%3A%2F%2Fu%3Apw%40h`.
_IN_ANOTHER = (
    r"(%((?:25){0,3})3a(?:/|%\2(?:2f)){2}(?:(?!%\2(?:3a|2f))[^\s/&])*%\2(?:3a))"
    r"(?:(?!%\2(?:2f))[^\s/&])*"
)
_ENCODED_PASSWORD = re.compile(_IN_ANOTHER + r"(%\2(?:40))", re.IGNORECASE)
_CUT_ENCODED_PASSWORD = re.compile(_IN_ANOTHER + r"\Z", re.IGNORECASE)
_NAME = re.compile(
    r"(?:[?&#;]|%(?:25){0,3}(?:3f|26|23|3b))(?:[^=&\s#%]|%(?!(?:25){0,3}(?:3d|26)))*",
    re.IGNORECASE,
)
_VALUE = re.compile(r"(=|%(?:25){0,3}3d)[^&\s#\"'<>]+", re.IGNORECASE)
_SECRET_NAME = re.compile(
    r"pass(?:word|wd|phrase)|secret|token|key|auth|jwt|sig(?:nature)?|code|credential",
    re.IGNORECASE,
)
# A longer text is cut, so that one request can't fill the log.
MAX_TEXT = 16_384


def _scrub(text: str) -> str:
    """Take Bearer tokens, URL passwords and secret query parameters out of a string."""
    more = len(text) - MAX_TEXT
    text = _BEARER.sub(r"\1***", text[:MAX_TEXT])
    text = _PASSWORD.sub(r"\1***@", text)
    text = _ENCODED_PASSWORD.sub(r"\1***\3", text)
    if more > 0:
        # The "@" that shows a password can be in the part that is gone.
        text = _CUT_PASSWORD.sub(r"\1***", text)
        text = _CUT_ENCODED_PASSWORD.sub(r"\1***", text)
    text = _scrub_query(text)
    return f"{text}... and {more} more characters" if more > 0 else text


def _scrub_query(text: str) -> str:
    kept: list[str] = []
    at = 0
    for name in _NAME.finditer(text):
        # A name in the value of a secret goes with it.
        if name.start() < at or not _SECRET_NAME.search(unquote(unquote(name[0]))):
            continue
        if value := _VALUE.match(text, name.end()):
            kept += [text[at : value.start()], value[1], "***"]
            at = value.end()
    return "".join([*kept, text[at:]])


def redact(value: object, key: str = "") -> object:
    """Put stars in place of each value whose key names a secret, however deep."""
    if SECRET.search(key):
        return "***"
    if isinstance(value, str):
        return _scrub(value)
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
    logging.getLogger("httpx2").setLevel(logging.WARNING)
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
