# Python kit

What it is: every rule of Ruff and ty decided, one pick per job, eight Opengrep rules of its own, and a FastAPI starter that passes all of it.
Why: Python runs whatever you write, so a missing type, a query built from text or a call without a deadline shows only when a user meets it.
The one rule: copy a profile whole, and change a rule in your copy with a comment that says why.

## Quick start

Copy the tables of a profile into your `pyproject.toml`: [service](profiles/service.pyproject.toml), [library](profiles/library.pyproject.toml) or [cli](profiles/cli.pyproject.toml). Copy [opengrep/request-input.yaml](opengrep/request-input.yaml) into your project's `opengrep/`, and two settings beside `pyproject.toml`: [kits/repo/betterleaks.toml](../repo/betterleaks.toml) as `.betterleaks.toml`, which the secret scan of `make verify` reads, and [kits/docker/.hadolint.yaml](../docker/.hadolint.yaml) with [kits/docker/scripts/check-docker.ts](../docker/scripts/check-docker.ts) in `scripts/`, which `make full` reads when there is a `Dockerfile`. The secret scan reads commits, so the folder must be a Git repository. Then run, from the top:

```sh
# 1. The packages of uv.lock, which ty and pytest read (uv 0.14.0)
uv sync --locked

# 2. Ruff 0.17.8: the rules, then the layout
ruff check .
ruff format --check .

# 3. ty 1.5.0: the types
ty check

# 4. The kit's own rules (Opengrep 2.3.0)
opengrep scan --config opengrep/request-input.yaml --enable-interfile --no-rewrite-rule-ids --error .

# 5. The Python analyzers: 30 rules for what Ruff and ty accept (first: uv add --dev coding-kit)
uv run --no-sync coding-kit .

# 6. The tests, test_architecture.py among them
uv run --no-sync pytest
```

[templates/Makefile](templates/Makefile) runs them all side by side as `make verify`, with the scans for secrets and workflows. [kits/repo/tools](../repo/tools/README.md) installs each tool at its pinned release.

A new service starts from [templates/app](templates/app): copy the folder with its `.gitignore`, then `templates/test_architecture.py` into its `tests/`, `templates/Makefile`, and the rules and settings above.

## What each check catches

| Check | Catches | Decided in |
| --- | --- | --- |
| Ruff 0.17.8 | Bugs, security holes, missing annotations and banned imports, one file at a time: 275 of its 980 rules are on for a service | [ruff.yaml](ruff.yaml) |
| ty 1.5.0 | What the types say can't work: 147 of its 164 rules are errors, and none is a warning | [ty.yaml](ty.yaml) |
| The kit's Opengrep rules | A value from outside that reaches a query, a shell, an address or a path, and the TLS and deadline switches that Ruff doesn't see | [checks.yaml](checks.yaml) |
| [The Python analyzers](analyzers/README.md) | What a value is for: a token made with `random`, a check whose answer nobody reads, an `UPDATE` with no `WHERE`. 30 rules | [their pages](analyzers/docs/README.md) |
| [test_architecture.py](templates/test_architecture.py) | A module that imports another one, shared code that imports a module, and code in no declared folder | The policy at its top |

The kit's own rules. [RULES.md](RULES.md) shows bad and good code for each:

| Rule | Severity | Reports |
| --- | --- | --- |
| [`python-sql-injection`](RULES.md#python-sql-injection) | 🔴 Critical | a text parameter or a request's value inside the text of a query |
| [`python-command-injection`](RULES.md#python-command-injection) | 🔴 Critical | the same inside a script for `sh -c`, `create_subprocess_shell()` or `exec_command()` |
| [`python-ssrf`](RULES.md#python-ssrf) | 🟠 High | a request's value that chooses the host of an outbound call |
| [`python-path-traversal`](RULES.md#python-path-traversal) | 🟠 High | a request's value, or an upload's file name, in the path of a file |
| [`python-tar-fully-trusted`](RULES.md#python-tar-fully-trusted) | 🟠 High | `extractall()` and `extract()` with `filter="fully_trusted"`, which lets a file of the archive land outside the folder |
| [`python-tls-verify-off`](RULES.md#python-tls-verify-off) | 🟠 High | `CERT_NONE`, `check_hostname = False`, `session.verify = False`, and `verify=VERIFY` where `VERIFY = False` |
| [`python-http-timeout`](RULES.md#python-http-timeout) | 🟡 Medium | a call on a client, a socket or a mail server that waits forever |
| [`python-unsafe-deserialization`](RULES.md#python-unsafe-deserialization) | 🟠 High | unsafe YAML, `_pickle`, `cloudpickle`, `joblib`, `numpy`, and `torch` deserialization loaders that Ruff misses |

## Picks

Ruff's `TID251` reports an import of what a pick replaces, and names the pick. [picks.yaml](picks.yaml) lists the banned names, and [atlases/python/picks.md](../../atlases/python/picks.md) has the facts.

| Job | Pick | Why |
| --- | --- | --- |
| HTTP service | FastAPI, on Uvicorn | It checks each request against the types in the code, and writes the OpenAPI document from them. |
| HTTP client | httpx | It has a deadline of five seconds unless the code says otherwise, and one API for sync and async code. |
| Faking a server in a test | httpx.MockTransport | It answers inside the client that the code already has, and needs no package. |
| Checking data from outside | pydantic | The type that ty reads is the type that is checked while the program runs. |
| Settings from the environment | pydantic-settings | A setting that is missing or of the wrong type stops the program when it starts, and a SecretStr prints as stars. |
| PostgreSQL driver | psycopg (version 3) | It sends the values beside the text, for sync and async code, and SQLAlchemy runs on it. |
| Tables as classes | SQLAlchemy 2 | Its Mapped columns have types that ty reads, for sync and async code. |
| Logs | structlog | Each line is an event with fields, which a machine can count, group and redact. |
| Tests | pytest, with Hypothesis for properties | A plain assert shows both values when it fails, and one set of fixtures serves every test. |
| Command line | Typer | The options are the function's typed parameters, so ty checks them too. |
| Installing packages | uv | uv.lock names each package with its hash, and nothing installs while the program runs. |
| A package's version and files | importlib.metadata and importlib.resources | setuptools 82 dropped pkg_resources, and a virtual environment that uv makes has no setuptools. |
| Dates and time zones | datetime with zoneinfo | The standard library reads the system's time zones, and a pytz zone passed as tzinfo is minutes off. |
| Reading TOML | tomllib | It is in the standard library since Python 3.11. |
| JSON | json, or orjson where json is too slow | ujson takes no more changes and its README sends you to orjson, and json has what simplejson was for. |
| Logs of a library | logging.getLogger(__name__), and leave the setup to the program | A library that configures logging changes the output of the program that imports it. |
| Errors of a library | an exception | A library that exits ends the program that imports it, before that program can clean up. |

The last two are bans of the `library` profile alone.

## Profiles

| | service | library | cli |
| --- | --- | --- | --- |
| Rules of Ruff that are on | 275 | 275 | 265 |
| `print` (`T201`, `T203`) and times without a zone (`DTZ`) | reported | reported | allowed |
| `sys.exit()`, `logging.basicConfig()` | allowed | reported | allowed |

`exclude-newer = "1 day"` makes uv leave out a release that is less than a day old. A fix that can't wait gets its own line: `exclude-newer-package = { httpx = "0 days" }`.

## Templates

| Template | What it holds |
| --- | --- |
| [app/](templates/app) | A FastAPI service: settings from the environment, one HTTP client with a deadline that opens and closes with the app, a deadline for each request, `/healthz`, JSON logs with the secrets starred out, and errors that tell the caller only a request ID |
| [test_architecture.py](templates/test_architecture.py) | Module boundaries, with Python's own `ast` and no package. It also runs without pytest |
| [Makefile](templates/Makefile) | `make verify`, `make full` and `make fix`. Two targets at a time on your computer, and one for each core in CI |
| [python.Dockerfile](../docker/templates/python.Dockerfile) | Python from uv, then a distroless image with no shell that runs as `65532:65532` |

## Known limits

- **Opengrep 2.3.0 doesn't read a t-string,** so a value inside one isn't followed. It reads the rest of the file, and calls the file "partially analyzed", as it does one with a `lazy import`, which its rules do follow.
- **The four rules that follow a value go by names where they can't see types:** a client is called `client`, `http` or `..._client`, where `redis_client`, `cache_client` and other stores are left alone, and a body model from another file ends in `In`, `Create`, `Update`, `Body`, `Request` or the like. What a lookup such as `repo.find(id)` gives back counts as yours, so an address that a user saved earlier isn't followed. RULES.md has the forms of [a shell command](RULES.md#python-command-injection) and [a TLS switch](RULES.md#python-tls-verify-off) that no rule sees.
- **`python-sql-injection` leaves migrations alone,** and a parameter that is called `where`, `query` or `..._sql`: whoever builds that text is reported instead.
- **ty needs the packages.** Without `uv sync` it reports each import. It reports an argument that Pydantic drops only when Pydantic is installed.
- **The starter needs a reverse proxy in public.** Uvicorn has no time limit for a request's header, so a client that sends half of one holds its connection. The proxy reads the whole header first.
- **Ruff knows `httpx` and not `httpx2`,** its fork, which Starlette's `TestClient` now asks for. Its timeout, TLS and async rules are silent on `httpx2`, so the starter has it for tests alone.

## Upgrades

Change [decisions.yaml](decisions.yaml) and [tools.tsv](../repo/tools/tools.tsv), and install the new release. `sh kits/python/rules.sh` writes its rules into [testdata/rules](testdata/rules), and `go test ./kits/python/...` fails until each new one is decided. Then run `go run ./cmd/render` here.

The tests run the real Ruff, ty and Opengrep. Each rule that is on has to report its own documented example or a fixture in [testdata/fixtures](testdata/fixtures), each clean fixture has to pass, and a rule that is off because another one does its work is tried on code that both report. `sh kits/python/test-app.sh` runs `make verify` in a copy of the starter, with its real packages.

## OWASP Top 10:2025 coverage

<!-- BEGIN GENERATED OWASP COVERAGE -->
Generated by `node invariants/attacks/coverage.ts --write` from [`invariants/attacks/manifest.json`](../../invariants/attacks/manifest.json) (44 of 58 attack samples statically caught). See [full attack proof coverage](../../invariants/attacks/COVERAGE.md).

| OWASP Top 10:2025 | Coverage | Rules & test templates | Uncovered |
| --- | ---: | --- | --- |
| A01 Broken Access Control | 8 of 13 | `known-origin`, `python-path-traversal`, `python-ssrf`, `python-tar-fully-trusted`, `redirect-target`, `shared-cache`, `websocket-origin` | `no-auth` (nothing yet), `owner` (nothing yet), `no-return` (nothing yet), `mass-assign` (nothing yet), `csrf` (nothing yet) |
| A02 Security Misconfiguration | 4 of 6 | `known-origin`, `python-tls-verify-off`, `secret-answer`, `session-cookie` | `xxe` (nothing yet), `clickjacking` (nothing yet) |
| A03 Software Supply Chain Failures | supply chain | `uv.lock hashes`, `exclude-newer = 1 day`, `osv-scanner` | — |
| A04 Cryptographic Failures | 6 of 6 | `S324`, `cipher-nonce`, `guessable-token`, `password-hash`, `plain-http`, `secret-compare` | — |
| A05 Injection | 16 of 18 | `S307`, `S602`, `S704`, `code-from-input`, `own-address`, `python-command-injection`, `python-sql-injection`, `server-html`, `shared-cache` | `option` (nothing yet), `prompt-injection` (nothing yet) |
| A06 Insecure Design | 1 of 2 | `stale-write` | `negative-amount` (nothing yet) |
| A07 Authentication Failures | 3 of 6 | `Betterleaks`, `token-check` | `secret-fallback` (nothing yet), `brute-force` (nothing yet), `user-enumeration` (nothing yet) |
| A08 Software or Data Integrity Failures | 2 of 2 | `S301`, `check-answer` | — |
| A09 Security Logging and Alerting Failures | 1 of 2 | `safe-logs` | `log-injection` (nothing yet) |
| A10 Mishandling of Exceptional Conditions | 3 of 3 | `bounded-read`, `error-text`, `fail-open` | — |
<!-- END GENERATED OWASP COVERAGE -->
