"""The command: reads the arguments, runs the rules, and answers with 0, 1 or 2."""

import argparse  # noqa: TID251 # Typer is a package, and this command needs none.
import os
import sys
import traceback
from collections.abc import Generator, Iterator, Sequence
from concurrent.futures import InterpreterPoolExecutor
from contextlib import closing
from dataclasses import dataclass
from functools import partial
from importlib.metadata import version
from pathlib import Path

from coding_kit.rules import RULES
from coding_kit.source import Report, Source, Unreadable, files, read

# How many files make up for the start of one more interpreter, which takes about 0.1 s.
_EACH = 16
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
    if not colon:
        return rule
    if not path.strip():
        raise argparse.ArgumentTypeError(f"name a file after {rule}:")
    target = Path(path)
    if target.is_relative_to(Path.cwd()):
        target = target.relative_to(Path.cwd())
    return f"{rule}:{target.as_posix()}"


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


@dataclass(frozen=True, slots=True)
class _Answer:
    """What the rules say of one file, as text that another interpreter can send."""

    findings: str = ""
    unreadable: str | None = None


def _check(allowed: frozenset[str], path: str) -> _Answer:
    try:
        source = read(path)
    except Unreadable as error:
        return _Answer(unreadable=str(error))
    return _Answer(
        "".join(
            f"{path}:{report.line}:{report.column}: {rule}: {report.message}\n"
            for report, rule in _findings(source, allowed)
        )
    )


def _answers(paths: list[str], allowed: frozenset[str]) -> Generator[_Answer]:
    """Checks each file, and gives the answers in the order of the paths."""
    check = partial(_check, allowed)
    workers = min(len(paths) // _EACH, os.process_cpu_count() or 1)
    if workers < 2:
        yield from map(check, paths)
    else:
        with InterpreterPoolExecutor(workers) as pool:
            yield from pool.map(check, paths)


def _run(options: argparse.Namespace) -> int:
    unreadable: list[str] = []
    paths: set[str] = set()
    for target in options.paths:
        try:
            paths.update(files(target))
        except Unreadable as error:
            unreadable.append(str(error))
    is_clean = True
    ordered = sorted(paths)
    with closing(_answers(ordered, frozenset(options.allow))) as answers:
        for path in ordered:
            try:
                answer = next(answers)
            except Exception as error:
                # Python itself would exit with 1, which says that the rules found something.
                traceback.print_exc()
                sys.stderr.write(f"coding-kit: {path}: a rule failed on this file\n")
                raise SystemExit(2) from error
            if answer.unreadable is not None:
                unreadable.append(answer.unreadable)
            if answer.findings:
                is_clean = False
                sys.stdout.write(answer.findings)
    for why in unreadable:
        sys.stderr.write(f"coding-kit: {why}\n")
    if unreadable:
        return 2
    return 0 if is_clean else 1
