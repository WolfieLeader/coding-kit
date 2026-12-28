"""A CLI may print and use the user's local time, and nothing more than that."""

import argparse  # want TID251
import datetime


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.parse_args()
    print(datetime.datetime.now())
    breakpoint()  # want T100
