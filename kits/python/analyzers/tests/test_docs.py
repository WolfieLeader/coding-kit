import re
from pathlib import Path

import pytest
from conftest import Run

from coding_kit.rules import RULES

DOCS = Path(__file__).parent.parent / "docs"


def examples(text: str) -> list[str]:
    """The Python blocks of a page. `<U+200B>` stands for that character."""
    code = re.sub(r"<U\+([0-9A-F]{4,6})>", lambda found: chr(int(found[1], 16)), text)
    return re.findall(r"^```python\n(.*?)^```$", code, re.DOTALL | re.MULTILINE)


def test_every_rule_has_a_page() -> None:
    names = [rule.name for rule in RULES]
    assert len(set(names)) == len(names)
    assert sorted(path.stem for path in DOCS.glob("*.md")) == sorted([*names, "README"])


def test_the_exception_of_the_readme_excuses_its_line(run: Run) -> None:
    (example,) = examples((DOCS.parent / "README.md").read_text())
    assert run({"main.py": f"import random\n{example}"}) == (0, [], [])


@pytest.mark.parametrize("name", [rule.name for rule in RULES])
def test_the_examples_of_a_page_do_what_it_says(run: Run, name: str) -> None:
    page = (DOCS / f"{name}.md").read_text()
    title, summary, severity = page.split("\n\n", 3)[:3]
    assert title == f"# {name}"
    found = re.match(r"\*\*Severity:\*\* (\S+ \w+) · ", severity)
    assert found
    row = f"| [`{name}`]({name}.md) | {found[1]} | {summary} |"
    assert row in (DOCS / "README.md").read_text().splitlines()
    bad, _, good = page.partition("\n## ✅ Good\n")
    for text, code in ((bad, 1), (good, 0)):
        blocks = examples(text)
        assert blocks
        for block in blocks:
            # `# test_main.py` in the first line names the file, for a rule that reads only tests.
            named = re.match(r"# (\S+\.py)\n", block)
            path = named[1] if named else "main.py"
            answer, out, _ = run({path: block})
            assert (answer, len(out)) == (code, code), block
            assert all(f": {name}: " in line for line in out)
