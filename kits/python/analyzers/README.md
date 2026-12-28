# coding-kit for Python

What it is: a command that finds mistakes in Python which Ruff and ty accept, such as a reset token made with `random`.
Why: those tools ask what a line does. These rules also ask what its value is for.
The one rule: run it beside the [Python kit](https://github.com/WolfieLeader/coding-kit/blob/main/kits/python/README.md), and not instead of it.

It needs Python 3.15 and no other package. It only reads your code, and never runs it.

## Quick start

It isn't on PyPI yet. From a clone of this repository, in your project:

```sh
uvx --from <clone>/kits/python/analyzers coding-kit .
```

Each finding is one line, `file:line:column: rule: message`, and the rule's page in [docs](docs/README.md) says why it matters and how to fix it.

| Exit code | Means |
| --- | --- |
| `0` | No finding |
| `1` | At least one finding, on stdout |
| `2` | A file that doesn't parse, a folder with no Python file, or a wrong argument, on stderr. The other files are still checked |

## What it reads

- **A folder:** every `.py` and `.pyi` file that git tracks or would add. Outside a repository, every one but those in hidden folders, `venv`, `site-packages`, `node_modules` and `__pycache__`.
- **A file:** that file, whatever its name is.
- **`testdata`:** left out, because it holds mistakes on purpose. Name the folder or the file to read it.

## Exceptions

On the line of the finding, or on a line of its own above it:

```python
# coding-kit: allow[guessable-token] -- a label in a demo, and nothing checks it
token = str(random.random())
```

An exception with no reason excuses nothing. One that has nothing to excuse is a finding too, so none stays behind.

For a file that you can't edit, such as a generated one, or to turn a rule off:

```sh
coding-kit --allow invisible-characters:src/generated.py .
coding-kit --allow guessable-token .
```

## Work on it

```sh
uv run --locked coverage run -m pytest
uv run --locked coverage report --fail-under=90
ruff check . && ruff format --check . && ty check
```

A new rule goes into the list of its topic in `src/coding_kit/rules`: `sql.py`, `web.py`, `secrets.py` or `runtime.py`. It gets a page in `docs`, whose examples the tests run, and a row in [docs/README.md](docs/README.md).
