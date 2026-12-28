"""Errors that nobody sees, and the values that they leave behind."""

import datetime
import logging

logger = logging.getLogger(__name__)


def load(path: str) -> str:
    file = open(path, encoding="utf-8")  # want SIM115
    try:
        return file.read()
    except Exception:  # want BLE001
        return ""


def add(item: str, items: list[str] = []) -> list[str]:  # want B006
    items.append(item)
    return items


def stamp() -> datetime.datetime:
    now = datetime.datetime.now()  # want DTZ005
    logger.info(f"stamped {now}")  # want G004
    print(now)  # want T201
    return now


def close(code: str) -> None:
    try:
        int(code)
    except ValueError:
        raise RuntimeError(code)  # want B904
