from collections.abc import Callable
from pathlib import Path

import pytest

from coding_kit.cli import main

type Answer = tuple[int, list[str], list[str]]
type Run = Callable[..., Answer]


@pytest.fixture
def run(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> Run:
    """Runs the command in a folder with these files: its exit code, and the lines of stdout and stderr."""
    monkeypatch.chdir(tmp_path)

    def run_in_folder(files: dict[str, str | bytes], *arguments: str) -> Answer:
        for name, content in files.items():
            path = tmp_path / name
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(content.encode() if isinstance(content, str) else content)
        code = main(arguments)
        said = capsys.readouterr()
        return code, said.out.splitlines(), said.err.splitlines()

    return run_in_folder
