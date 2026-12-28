"""The command: reads the arguments, runs the rules, and answers with 0, 1 or 2."""

import argparse  # noqa: TID251 # Typer is a package, and this command needs none.
import os
import sys
import traceback
from collections.abc import Iterator, Sequence
from importlib.metadata import version
from pathlib import PurePath

from coding_kit.rules import RULES
from coding_kit.source import Report, Source, Unreadable, files, read

_NAMES = frozenset(rule.name for rule in RULES)
_EPILOG = """\
rules:
{rules}

An exception in the code goes on the line or above it: # coding-kit: allow[RULE] -- the reason
The exit code is 0 for no finding, 1 for any, and 2 when a file or the command can't be read."""


def _allowed(text: str) -> str:
    """Checks the name of the rule, because a mistyped one would allow nothing."""
    rule, colon, path = text.partition(":")
    if rule not in _NAMES:
        raise argparse.ArgumentTypeError(f"no rule is named {rule}")
    return f"{rule}:{PurePath(path).as_posix()}" if colon else rule


def _parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="coding-kit",
        description="Finds mistakes in Python that Ruff and ty accept.",
        epilog=_EPILOG.format(
            rules="\n".join(f"  {rule.name}: {rule.says}" for rule in RULES)
        ),
        formatter_class=argparse.RawDescriptionHelpFormatter,
        allow_abbrev=False,
    )
    parser.add_argument(
        "paths",
        nargs="*",
        default=["."],
        metavar="PATH",
        help="a file or a folder (default: .)",
    )
    parser.add_argument(
        "--allow",
        action="append",
        default=[],
        type=_allowed,
        metavar="RULE[:PATH]",
        help="turn a rule off, or only in one file",
    )
    parser.add_argument(
        "--version", action="version", version=f"coding-kit {version('coding-kit')}"
    )
    return parser


def _exceptions(
    source: Source, found: set[tuple[Report, str]]
) -> Iterator[tuple[Report, str]]:
    """Takes out what the exceptions in a file excuse, and gives what is wrong with the exceptions."""
    for allow in source.allows:
        if allow.rule not in _NAMES:
            message = (
                f"no rule is named {allow.rule}"
                if allow.rule
                else "name the rule: allow[rule] -- the reason"
            )
        elif not allow.has_reason:
            message = f"say why: allow[{allow.rule}] -- the reason"
        elif excused := {
            one for one in found if one[1] == allow.rule and one[0].line in allow.covers
        }:
            found -= excused
            continue
        else:
            message = f"{allow.rule} finds nothing here, so delete the exception"
        yield Report(allow.line, allow.column, message), "allow"


def _findings(source: Source, allowed: frozenset[str]) -> list[tuple[Report, str]]:
    # The exceptions are read before `--allow`, or a rule that is off would make each of them an unused one.
    found = {(report, rule.name) for rule in RULES for report in rule.check(source)}
    wrong = list(_exceptions(source, found))
    return sorted(
        [
            one
            for one in found
            if allowed.isdisjoint({one[1], f"{one[1]}:{source.path}"})
        ]
        + wrong
    )


def main(arguments: Sequence[str] | None = None) -> int:
    """Runs the command, and gives its exit code."""
    options = _parser().parse_intermixed_args(arguments)
    try:
        code = _run(options)
        sys.stdout.flush()
    except OSError as error:
        # Nobody can read the answer when the output is gone, and Python would try once more at its end.
        os.dup2(os.open(os.devnull, os.O_WRONLY), sys.stdout.fileno())
        sys.stderr.write(f"coding-kit: {error}\n")
        return 2
    return code


def _run(options: argparse.Namespace) -> int:
    allowed = frozenset(options.allow)
    unreadable: list[str] = []
    paths: set[str] = set()
    for target in options.paths:
        try:
            paths.update(files(target))
        except Unreadable as error:
            unreadable.append(str(error))
    is_clean = True
    for path in sorted(paths):
        try:
            source = read(path)
        except Unreadable as error:
            unreadable.append(str(error))
            continue
        try:
            findings = _findings(source, allowed)
        except Exception as error:
            # Python itself would exit with 1, which says that the rules found something.
            traceback.print_exc()
            sys.stderr.write(f"coding-kit: {path}: a rule failed on this file\n")
            raise SystemExit(2) from error
        for report, rule in findings:
            is_clean = False
            sys.stdout.write(
                f"{path}:{report.line}:{report.column}: {rule}: {report.message}\n"
            )
    for why in unreadable:
        sys.stderr.write(f"coding-kit: {why}\n")
    if unreadable:
        return 2
    return 0 if is_clean else 1
