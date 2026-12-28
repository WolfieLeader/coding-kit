"""A library leaves the output and the end of the program to the program."""

import logging
import sys


def load(path: str) -> str:
    logging.basicConfig()  # want TID251
    if not path:
        sys.exit(1)  # want TID251
    print(path)  # want T201
    return path
