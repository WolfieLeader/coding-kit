# Toolchain

CPython, uv, Ruff and the type checkers, as of 2026-12-28. Snapshot basis and method: [README.md](README.md).

## CPython

- **3.15.3** came out on 2026-12-08, the third maintenance release of 3.15 ([release page](https://www.python.org/downloads/release/python-3153/)).
- **Support** ([Python Developer's Guide](https://devguide.python.org/versions/)):

  | Version | State | First release | End of life |
  | --- | --- | --- | --- |
  | 3.15 | bugfix | 2026-10-09 | 2031-10 |
  | 3.14 | bugfix | 2025-10-07 | 2030-10 |
  | 3.13 | security | 2024-10-07 | 2029-10 |
  | 3.12 | security | 2023-10-02 | 2028-10 |
  | 3.11 | security | 2022-10-24 | 2027-10 |
  | 3.10 | end of life | 2021-10-04 | 2026-10-01 |

- **New in 3.15** ([What's New](https://docs.python.org/3/whatsnew/3.15.html)): explicit lazy imports (PEP 810), UTF-8 as the default encoding (PEP 686), a built-in sentinel type (PEP 661), unpacking in comprehensions (PEP 798), `TypedDict` with typed extra items (PEP 728), `TypeForm` (PEP 747) and a `profiling` package with a sampling profiler (PEP 799).
- **Wheels for 3.15:** the latest `psycopg-binary` (3.3.11), `orjson` (3.13.0) and `granian` (2.8.10) ship `cp315` wheels. `pydantic-core` has them from 2.48.0. Pydantic 2.14.0 (2026-10-08) "adds support for Python 3.15" ([release](https://github.com/pydantic/pydantic/releases/tag/v2.14.0)); 2.12 and 2.13 pin an older `pydantic-core` and don't list 3.15.

## uv

- **0.14.0** came out on 2026-12-17 ([release](https://github.com/astral-sh/uv/releases/tag/0.14.0)). License `MIT OR Apache-2.0`. It makes the cache content-addressed, uses the system's certificates on macOS and Windows, and holds a download to the size that the index or `uv.lock` states.
- **It installs Python too:** `uv python install 3.15.3` ([docs](https://docs.astral.sh/uv/guides/install-python/)).
- **Cooldown.** `exclude-newer` takes a timestamp, or a duration such as `24 hours` or `P7D`, and leaves out each file that was uploaded later. A day is 24 hours, and months and years are refused ([settings](https://docs.astral.sh/uv/reference/settings/#exclude-newer)). uv's docs call this a dependency cooldown, "a good way to improve security posture by delaying package updates until the community has had the opportunity to vet new versions of packages" ([docs](https://docs.astral.sh/uv/concepts/resolution/#dependency-cooldowns)).
  - Run: with `exclude-newer = "1 day"`, uv chose FastAPI 0.169.0 over 0.169.1, which was hours old. `exclude-newer-package = { fastapi = "0 days" }` let 0.169.1 in.
  - Run: `uv.lock` records the duration as `exclude-newer-span = "P1D"`.

| Package manager | Version (date) | License | Downloads, last week | Advisories (2026) |
| --- | --- | --- | ---: | ---: |
| [uv](https://pypi.org/project/uv/) | 0.14.0 (2026-12-17) | MIT OR Apache-2.0 | 63,970,970 | 7 (4) |
| [pip](https://pypi.org/project/pip/) | 26.3.1 (2026-12-10) | MIT | 137,610,414 | 13 (5) |
| [Poetry](https://pypi.org/project/poetry/) | 2.5.4 (2026-12-28) | MIT | 8,601,098 | 5 (2) |
| [PDM](https://pypi.org/project/pdm/) | 2.30.0 (2026-12-22) | MIT | 343,008 | 5 (4) |

uv is also installed by a script and by Homebrew, which PyPI doesn't count.

## Ruff

- **0.17.8** came out on 2026-12-17 ([release](https://github.com/astral-sh/ruff/releases/tag/0.17.8)). License MIT. It is a linter and a formatter.
- **Rules:** `ruff rule --all --output-format json` lists 980: 815 stable, 148 in preview and 17 removed. 407 run with no configuration.
- **Preview** is a promise of nothing: a preview rule may change or go in any release, and runs only with `preview = true` ([docs](https://docs.astral.sh/ruff/preview/)).
- **Versions:** a minor release may add a rule to the default set or change what a stable rule reports, and a patch release may not ([versioning policy](https://docs.astral.sh/ruff/versioning/)).
- **`target-version`** knows `py315`. Run: Ruff reads t-strings, `lazy import` and type parameters.

## Type checkers

| Checker | Version (date) | License | Written in | Downloads, last week | State |
| --- | --- | --- | --- | ---: | --- |
| [ty](https://github.com/astral-sh/ty) | 1.5.0 (2026-12-17) | MIT | Rust | 13,385,735 | Stable since 1.0.0 |
| [Pyrefly](https://github.com/facebook/pyrefly) | 1.5.3 (2026-12-08) | MIT | Rust | 3,224,715 | Stable since 1.0.0 |
| [basedpyright](https://github.com/DetachHead/basedpyright) | 1.40.3 (2026-12-23) | MIT | TypeScript | 8,239,246 | Maintenance only |
| [Pyright](https://github.com/microsoft/pyright) | 1.1.414 (2026-09-10) | MIT | TypeScript | 13,485,807 (the PyPI wrapper) | Stable |
| [mypy](https://github.com/python/mypy) | 2.5.0 (2026-12-16) | MIT | Python, compiled | 47,733,844 | Stable |

- **ty 1.0.0** (2026-12-01) is its first stable release: "We're now ready to recommend ty for production use to all users" ([release](https://github.com/astral-sh/ty/releases/tag/1.0.0)). Its authors publish these numbers in the same place:
  - it is the fastest on 16 of 18 projects, 1.46 times as fast as Pyrefly;
  - it passes 95% of the files of Python's typing conformance suite, and mypy passes 57%.
- **ty 1.5.0** (2026-12-17) adds the opt-in rule `non-exhaustive-match` ([release](https://github.com/astral-sh/ty/releases/tag/1.5.0)). Before it, 1.3.0 moved the Django support to `django-stubs`, and 1.4.0 renamed `unused-awaitable` to `unused-coroutine` and asks for uv 0.13.2 where it works with uv ([1.3.0](https://github.com/astral-sh/ty/releases/tag/1.3.0), [1.4.0](https://github.com/astral-sh/ty/releases/tag/1.4.0)). The old name still works, with a warning.
- **ty's versions:** a patch release holds fixes, and a minor release may report new type errors ([release 1.0.0](https://github.com/astral-sh/ty/releases/tag/1.0.0)).
- **ty knows Pydantic:** its support is built in, with no plugin ([docs](https://docs.astral.sh/ty/features/third-party/pydantic/)).
- **Pyrefly 1.0.0** came out on 2026-05-12. It "is already the default type checker for Instagram at Meta" ([release](https://github.com/facebook/pyrefly/releases/tag/1.0.0)).
- **basedpyright** "is now in maintenance mode. No new features will be added and no new pyright releases will be merged" ([release 1.40.3](https://github.com/DetachHead/basedpyright/releases/tag/v1.40.3)).
