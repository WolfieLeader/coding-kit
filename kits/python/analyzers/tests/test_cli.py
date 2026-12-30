import inspect
import os
import runpy
import shutil
import subprocess
import sys
from collections.abc import Generator
from pathlib import Path
from typing import NoReturn

import pytest
from conftest import Run

from coding_kit.cli import _answers, main
from coding_kit.source import Rule, Source

BAD = "import random\n\ntoken = str(random.random())\n"
FOUND = "main.py:3:13: guessable-token: "


def test_finds_nothing_in_clean_code(run: Run) -> None:
    assert run({"main.py": "print('hello')\n"}) == (0, [], [])


def test_prints_the_place_the_rule_and_the_message(run: Run) -> None:
    code, out, err = run({"main.py": BAD})
    assert (code, len(out), err) == (1, 1, [])
    assert out[0].startswith(FOUND)


def test_counts_characters_and_not_bytes(run: Run) -> None:
    _, out, _ = run(
        {"main.py": 'import random\n\nx = "éé"; token = str(random.random())\n'}
    )
    assert out[0].startswith("main.py:3:23: ")


@pytest.mark.parametrize("ending", ["\r\n", "\r"])
def test_reads_each_line_ending(run: Run, ending: str) -> None:
    files = {
        "main.py": BAD.replace("\n", ending),
        "excused.py": BAD.replace(
            "())\n", "())  # coding-kit: allow[guessable-token] -- a demo\n"
        ),
    }
    code, out, _ = run(files)
    assert (code, len(out)) == (1, 1)
    assert out[0].startswith(FOUND)


@pytest.mark.parametrize(
    ("content", "why"),
    [
        ("def f(:\n", "main.py:1:7: invalid syntax"),
        ("x = (\n", "main.py:1:5: '(' was never closed"),
        (b"x = '\xff'\n", "main.py:"),
        ("x = '\0'\n", "main.py:"),
        ("# coding: nonsense\n", "main.py:1:1: unknown encoding: nonsense"),
        ("# coding: rot13\n", "main.py: 'rot13' is not a text encoding"),
        ("-" * 100_000 + "1\n", "main.py: "),
    ],
)
def test_never_skips_a_file_that_does_not_parse(
    run: Run, content: str | bytes, why: str
) -> None:
    code, out, err = run({"main.py": content, "other.py": BAD})
    assert code == 2
    assert err[0].startswith(f"coding-kit: {why}")
    # The others are still checked.
    assert out[0].startswith("other.py:3:13: ")


def test_does_not_pass_off_a_failed_rule_as_a_finding(
    run: Run, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    def fail(_: Source) -> NoReturn:
        raise RecursionError

    monkeypatch.setattr("coding_kit.cli.RULES", [Rule("broken", "fails", fail)])
    with pytest.raises(SystemExit) as stopped:
        run({"main.py": "x = 1\n"})
    assert stopped.value.code == 2
    assert capsys.readouterr().err.endswith(
        "RecursionError\ncoding-kit: main.py: a rule failed on this file\n"
    )


def test_says_the_same_of_many_files(run: Run, monkeypatch: pytest.MonkeyPatch) -> None:
    every = {f"app/{i:02}.py": BAD if i % 3 else "x = (" for i in range(40)}
    together = run(every)
    monkeypatch.setattr("coding_kit.cli._EACH", 1000)
    alone = run(every)
    assert (together[0], len(together[1]), len(together[2])) == (2, 26, 14)
    assert together == alone


@pytest.mark.parametrize("count", [1, 40])
def test_ends_its_workers_before_it_answers(
    run: Run, monkeypatch: pytest.MonkeyPatch, count: int
) -> None:
    kept: list[Generator[object]] = []

    def keep(paths: list[str], allowed: frozenset[str]) -> Generator[object]:
        kept.append(_answers(paths, allowed))
        return kept[-1]

    # Python closes a generator that nobody holds, and this test holds it.
    monkeypatch.setattr("coding_kit.cli._answers", keep)
    assert run({f"app/{i:02}.py": "x = 1\n" for i in range(count)}) == (0, [], [])
    assert [inspect.getgeneratorstate(one) for one in kept] == [inspect.GEN_CLOSED]


def test_reads_a_file_in_another_encoding(run: Run) -> None:
    text = f"# coding: latin-1\n# é\n{BAD}".encode("latin-1")
    code, out, _ = run({"main.py": text})
    assert (code, out[0][:14]) == (1, "main.py:5:13: ")


def test_keeps_what_the_parser_warns_of_to_itself(run: Run) -> None:
    assert run({"main.py": "x = '\\d'\n"}) == (0, [], [])


@pytest.mark.parametrize(
    "arguments",
    [
        ["--allow", "nonsense"],
        ["--allow"],
        ["--nonsense"],
        ["--allow", "allow"],
        ["--allow", "guessable-token:"],
        ["--allow", "guessable-token:   "],
    ],
)
def test_refuses_a_wrong_argument(
    arguments: list[str], capsys: pytest.CaptureFixture[str]
) -> None:
    with pytest.raises(SystemExit) as stopped:
        main(arguments)
    assert stopped.value.code == 2
    assert "usage: coding-kit" in capsys.readouterr().err


def test_lists_the_rules(capsys: pytest.CaptureFixture[str]) -> None:
    with pytest.raises(SystemExit) as stopped:
        main(["--help"])
    assert stopped.value.code == 0
    assert "  guessable-token: " in capsys.readouterr().out


@pytest.mark.parametrize(
    ("target", "why"),
    [("gone", "gone: no such file or folder"), (".", ".: no Python file in it")],
)
def test_refuses_to_check_nothing(run: Run, target: str, why: str) -> None:
    assert run({"README.md": "# No code\n"}, target) == (2, [], [f"coding-kit: {why}"])


@pytest.mark.parametrize(
    "arguments",
    [
        ["a.py", "--allow", "guessable-token:a.py", "./-x.py"],
        ["--allow", "guessable-token:a.py", "--", "a.py", "-x.py"],
        ["a.py", "--allow=guessable-token:a.py", "--", "-x.py"],
    ],
)
def test_takes_options_and_paths_in_any_order(run: Run, arguments: list[str]) -> None:
    code, out, _ = run({"a.py": BAD, "-x.py": BAD}, *arguments)
    assert (code, len(out)) == (1, 1)
    assert out[0].startswith("-x.py:")


def test_reads_the_named_files_and_folders_once(run: Run, tmp_path: Path) -> None:
    files = {"a/one.py": BAD, "b/script": BAD, "c/left.py": BAD}
    code, out, _ = run(files, "a", "./a/one.py", str(tmp_path / "b/script"))
    assert code == 1
    assert [line.partition(":")[0] for line in out] == ["a/one.py", "b/script"]


def test_leaves_out_what_belongs_to_a_tool_or_is_wrong_on_purpose(run: Run) -> None:
    left_out = [
        ".venv/x.py",
        "venv/x.py",
        "a/node_modules/x.py",
        "a/testdata/x.py",
        "notes.txt",
    ]
    files = dict.fromkeys(left_out, BAD)
    assert run({**files, "main.py": "x = 1\n"}) == (0, [], [])
    assert run({}, "a/testdata")[0] == 1


def test_says_that_it_cannot_read_a_folder(run: Run, tmp_path: Path) -> None:
    closed = tmp_path / "closed"
    closed.mkdir(mode=0)
    try:
        code, _, err = run({"main.py": "x = 1\n"})
    finally:
        closed.chmod(0o700)
    assert (code, len(err)) == (2, 1)
    assert "Permission denied" in err[0]


@pytest.mark.parametrize("mode", [0, 0o600])
@pytest.mark.parametrize("target", [".", "closed"])
@pytest.mark.parametrize("has_git", [False, True])
@pytest.mark.usefixtures("no_git_settings")
def test_never_passes_over_a_closed_folder(
    run: Run, tmp_path: Path, mode: int, target: str, *, has_git: bool
) -> None:
    run({"main.py": "x = 1\n", "closed/bad.py": BAD}, "main.py")
    if has_git:
        git(tmp_path, "init", "-q")
    closed = tmp_path / "closed"
    closed.chmod(mode)
    try:
        code, _, err = run({}, target)
    finally:
        closed.chmod(0o700)
    assert (code, len(err)) == (2, 1)
    assert "closed" in err[0]
    assert "Permission denied" in err[0]


def test_says_that_it_cannot_read_a_file(run: Run, tmp_path: Path) -> None:
    run({"main.py": "x = 1\n"})
    (tmp_path / "main.py").chmod(0)
    assert run({}) == (2, [], ["coding-kit: main.py: Permission denied"])


def git(folder: Path, *arguments: str) -> None:
    subprocess.run(["git", *arguments], cwd=folder, check=True)


@pytest.fixture
def no_git_settings(monkeypatch: pytest.MonkeyPatch) -> None:
    for name in ("GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE"):
        monkeypatch.delenv(name, raising=False)
    monkeypatch.setenv("GIT_CONFIG_GLOBAL", "/dev/null")
    monkeypatch.setenv("GIT_CONFIG_SYSTEM", "/dev/null")


@pytest.mark.usefixtures("no_git_settings")
def test_reads_what_git_tracks_or_would_add(
    run: Run, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    files = {
        ".gitignore": "ignored/\n",
        "ignored/x.py": BAD,
        "app/tracked.py": BAD,
        "app/gone.py": BAD,
        "app/with space\n.py": BAD,
        "app/new.py": BAD,
    }
    for name, content in files.items():
        path = tmp_path / name
        path.parent.mkdir(exist_ok=True)
        path.write_text(content)
    git(tmp_path, "init", "-q")
    git(tmp_path, "add", "app/tracked.py", "app/gone.py")
    (tmp_path / "app/gone.py").unlink()
    code, out, _ = run({})
    assert code == 1
    assert [line for line in out if line.endswith(")")] == []
    assert sum("guessable-token" in line for line in out) == 3
    assert not any("ignored" in line for line in out)
    # A Git hook runs with the place of its own repository in the environment.
    monkeypatch.setenv("GIT_DIR", str(tmp_path / ".git"))
    assert sum("guessable-token" in line for line in run({}, "app")[1]) == 3


def test_works_without_git(run: Run, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("PATH", "")
    assert run({"main.py": BAD})[0] == 1


def test_turns_a_rule_off(run: Run, tmp_path: Path) -> None:
    files = {"main.py": BAD, "other.py": BAD}
    assert run(files, "--allow", "guessable-token") == (0, [], [])
    code, out, _ = run(files, "--allow", "guessable-token:./main.py")
    assert (code, len(out)) == (1, 1)
    assert out[0].startswith("other.py:")
    code, out, _ = run(files, "--allow", f"guessable-token:{tmp_path / 'main.py'}")
    assert (code, len(out)) == (1, 1)
    assert out[0].startswith("other.py:")
    both = ["--allow=guessable-token:main.py", "--allow=guessable-token:other.py"]
    assert run(files, *both) == (0, [], [])


REASON = "# coding-kit: allow[guessable-token] -- a label in a demo"


@pytest.mark.parametrize(
    "code",
    [
        f"token = str(random.random())  {REASON}\n",
        f"token = str(random.random())  # noqa: S311 {REASON}\n",
        f"{REASON}\ntoken = str(random.random())\n",
        f"{REASON}\n# More words.\ntoken = str(random.random())\n",
        f"def f():\n    {REASON}\n    token = str(random.random())\n",
    ],
)
def test_an_exception_with_a_reason_excuses_its_line(run: Run, code: str) -> None:
    files = {"main.py": f"import random\n{code}"}
    assert run(files) == (0, [], [])
    # A rule that is off leaves no exception unused.
    assert run(files, "--allow", "guessable-token") == (0, [], [])


@pytest.mark.parametrize(
    ("comment", "why"),
    [
        ("allow[guessable-token]", "say why: allow[guessable-token] -- the reason"),
        ("allow[guessable-token] --", "say why: allow[guessable-token] -- the reason"),
        (
            "allow[guessable-token] because",
            "say why: allow[guessable-token] -- the reason",
        ),
        ("allow[nonsense] -- why", "no rule is named nonsense"),
        ("allow -- why", "name the rule: allow[rule] -- the reason"),
        ("allow[] -- why", "name the rule: allow[rule] -- the reason"),
    ],
)
def test_a_wrong_exception_excuses_nothing(run: Run, comment: str, why: str) -> None:
    line = "token = str(random.random())"
    code, out, _ = run({"main.py": f"import random\n{line}  # coding-kit: {comment}\n"})
    assert (code, len(out)) == (1, 2)
    assert out[0].startswith("main.py:2:13: guessable-token: ")
    assert out[1] == f"main.py:2:31: allow: {why}"


@pytest.mark.parametrize(
    "code",
    [
        f"x = 1  {REASON}\n",
        f"{REASON}\n\ntoken = str(random.random())\n",
        # Beside code it covers its own line, and not the next one too.
        f"x = 1  {REASON}\ntoken = str(random.random())\n",
        f"token = str(random.random())\n{REASON}\n",
    ],
)
def test_an_unused_exception_is_a_finding(run: Run, code: str) -> None:
    _, out, _ = run({"main.py": f"import random\n{code}"})
    unused = "allow: guessable-token finds nothing here, so delete the exception"
    assert sum(line.endswith(unused) for line in out) == 1
    assert len(out) == 1 + code.count("token = ")


def test_reads_no_exception_in_a_string(run: Run) -> None:
    code, out, _ = run(
        {"main.py": f'import random\ntoken = f"{REASON}{{random.random()}}"\n'}
    )
    assert (code, len(out)) == (1, 1)


def test_two_exceptions_can_stand_above_one_line(run: Run) -> None:
    hidden = "# coding-kit: allow[invisible-characters] -- a sample"
    code = f'import random\n{REASON}\n{hidden}\ntoken = f"\u200b{{random.random()}}"\n'
    assert run({"main.py": code}) == (0, [], [])


def test_an_exception_above_decorators_covers_the_function(run: Run) -> None:
    allow = "# coding-kit: allow[failable-tests] -- intentional smoke check"
    single = f"import pytest\n{allow}\n@pytest.mark.slow\ndef test_one():\n    pass\n"
    assert run({"test_one.py": single}) == (0, [], [])
    multi = (
        f"import pytest\n{allow}\n@pytest.mark.slow\n"
        "@pytest.mark.parametrize(\n    'x',\n    [1, 2],\n)\n"
        "def test_two(x):\n    pass\n"
    )
    assert run({"test_two.py": multi}) == (0, [], [])
    blank = (
        f"import pytest\n{allow}\n\n@pytest.mark.slow\ndef test_three():\n    pass\n"
    )
    code, out, _ = run({"test_three.py": blank})
    assert code == 1
    assert any("finds nothing here" in line for line in out)


def test_production_e2e_module_is_not_treated_as_a_test(run: Run) -> None:
    code, out, _ = run({"app/e2e/handlers.py": BAD}, "app/e2e/handlers.py")
    assert code == 1
    assert out[0].startswith("app/e2e/handlers.py:3:13: guessable-token: ")
    assert run({"tests/e2e/helpers.py": BAD}, "tests/e2e/helpers.py") == (0, [], [])
    assert run({"e2e/test_login.py": BAD}, "e2e/test_login.py") == (0, [], [])


def test_does_not_pass_off_a_closed_pipe_as_a_finding(run: Run, tmp_path: Path) -> None:
    run({"main.py": BAD})
    read_end, write_end = os.pipe()
    os.close(read_end)
    try:
        done = subprocess.run(
            [sys.executable, "-m", "coding_kit"],
            cwd=tmp_path,
            stdout=write_end,
            stderr=subprocess.PIPE,
            text=True,
            check=False,
        )
    finally:
        os.close(write_end)
    assert (done.returncode, done.stderr) == (
        2,
        "coding-kit: [Errno 32] Broken pipe\n",
    )


def test_runs_as_a_module_and_as_a_command(
    run: Run, monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    run({"main.py": BAD})
    monkeypatch.setattr(sys, "argv", ["coding-kit", "."])
    with pytest.raises(SystemExit) as stopped:
        runpy.run_module("coding_kit", run_name="__main__")
    assert stopped.value.code == 1
    command = shutil.which("coding-kit", path=Path(sys.executable).parent)
    assert command
    done = subprocess.run(
        [command, "."], cwd=tmp_path, capture_output=True, text=True, check=False
    )
    assert (done.returncode, done.stdout[: len(FOUND)]) == (1, FOUND)
