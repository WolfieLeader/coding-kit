# Python atlas

The Python toolchain at 3.15, the libraries that do each common job, and what the open-source checkers see of Python's security mistakes.

## Snapshot

- Date: 2026-12-28, for versions, upload dates, downloads, advisories and fetched pages.
- Reference versions: CPython 3.15.3, uv 0.14.0, Ruff 0.17.8, ty 1.1.0, Opengrep 2.2.0 and OSV-Scanner 2.8.1. These six were installed and run.

## Numbers

| Count | What was counted |
| ---: | --- |
| 980 | Entries of `ruff rule --all` at 0.17.8: 815 stable, 148 in preview, 17 removed. |
| 407 | Ruff rules that run with no configuration at 0.17.8. Three of them are from `flake8-bandit`. |
| 73 | `flake8-bandit` (`S`) rules in Ruff: 58 stable, 13 in preview, 2 removed. |
| 163 | Rules of ty 1.1.0: 110 are errors by default, 33 warnings, 20 ignored. |
| 37 | Libraries compared in [picks.md](picks.md) by version, license, downloads and advisories. |
| 1 of 5 | Type checkers in [toolchain.md](toolchain.md#type-checkers) that stopped taking features: basedpyright, in November 2026. |

## Files

| File | Contents |
| --- | --- |
| [toolchain.md](toolchain.md) | CPython 3.15 and its support window, uv and its cooldown, Ruff's rule set and what "preview" promises, ty against Pyrefly, basedpyright, Pyright and mypy. |
| [picks.md](picks.md) | HTTP servers, HTTP clients, validation, settings, PostgreSQL, logs, tests, command lines and JSON: versions, dates, licenses, downloads and advisories side by side. |
| [security.md](security.md) | What Ruff's `S` rules, Opengrep and OSV-Scanner report and miss, measured, and the defaults of Python's own library. |

## Method

- **Versions, dates and licenses:** `https://pypi.org/pypi/<package>/json`. The date is the upload of the latest version's first file.
- **Downloads:** `https://pypistats.org/api/packages/<package>/recent`, field `last_week`.
- **Advisories:** `POST https://api.osv.dev/v1/query` with the package in the `PyPI` ecosystem. Only entries whose ID starts with `GHSA` count, so that one flaw with a GHSA and a PYSEC entry counts once. The year is that of `published`. An entry counts whatever version it affects.
- **Rule counts:** `ruff rule --all --output-format json`, `ruff check --isolated --show-settings` and `ty explain rule --output-format json`, from the installed versions.
- **"Run"** in a table means that a sample went through the installed tool on 2026-12-28. Everything else was read.

## Coverage limits

- Downloads count continuous integration and mirrors. They show use, not preference.
- A count of advisories follows how much a project is looked at as well as how many flaws it has.
- No benchmark was run. The speeds are the ones that a tool's authors published, and they say so.
- Data science, notebooks, Django applications and packages with C or Rust code are outside this snapshot.
