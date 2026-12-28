# Security checks

What Ruff's `S` rules, Opengrep and OSV-Scanner report and miss in Python, as of 2026-12-28. Snapshot basis and method: [README.md](README.md). A line that starts with "Run" was measured with the installed tool.

## Ruff's `S` rules

`flake8-bandit` in Ruff ports the checks of [Bandit](https://pypi.org/project/bandit/) (1.9.4, 2026-02-25). It has 73 rules at 0.17.8: 58 stable, 13 in preview (`S401` to `S415`, which report an import) and 2 removed (`S320`, `S410`). With no configuration, three run: `S102`, `S110` and `S112`.

Ruff reads one file at a time and doesn't follow a value from one function to another.

| Mistake | Rule | Reports | Run: stays silent on |
| --- | --- | --- | --- |
| SQL made of text | [`S608`](https://docs.astral.sh/ruff/rules/hardcoded-sql-expression/) | Text that looks like SQL and is joined or formatted | `query += ...`. It also reports an English sentence that starts like SQL |
| A shell | [`S602`](https://docs.astral.sh/ruff/rules/subprocess-popen-with-shell-equals-true/), [`S605`](https://docs.astral.sh/ruff/rules/start-process-with-a-shell/) | `shell=True`, `os.system` | `["sh", "-c", script]`, `asyncio.create_subprocess_shell` |
| Certificates not checked | [`S501`](https://docs.astral.sh/ruff/rules/request-with-no-cert-validation/), [`S323`](https://docs.astral.sh/ruff/rules/suspicious-unverified-context-usage/) | `verify=False` in `requests` and `httpx`, `ssl._create_unverified_context` | `context.verify_mode = ssl.CERT_NONE`, `verify=False` in `httpx2` |
| No deadline | [`S113`](https://docs.astral.sh/ruff/rules/request-without-timeout/) | `requests` with no timeout, `timeout=None` in `requests` and `httpx` | `httpx2` |
| A weak hash | [`S324`](https://docs.astral.sh/ruff/rules/hashlib-insecure-hash-function/) | `hashlib.md5` and `hashlib.sha1`, unless `usedforsecurity=False` | |
| A request to an address from outside | none | | |
| A path from outside | none | | |

## Opengrep

[Opengrep](https://github.com/opengrep/opengrep) 2.2.0 came out on 2026-12-16 ([release](https://github.com/opengrep/opengrep/releases/tag/v2.2.0)). It follows a value from a source to a sink ("taint mode"), and across files with `--enable-interfile`. This release reads type parameters (PEP 695).

- Run: it doesn't read a t-string. It reads the rest of the file, reports it as "partially analyzed" and names it with `--verbose`. With `--quiet` it says nothing.
- Run: it also calls a file with a `lazy import` "partially analyzed", and its rules still follow the imported names and their aliases.

## OSV-Scanner

[OSV-Scanner](https://github.com/google/osv-scanner) 2.8.1 came out on 2026-12-22. For Python it reads `uv.lock`, `pylock.toml`, `poetry.lock`, `pdm.lock`, `Pipfile.lock` and `requirements.txt` ([docs](https://google.github.io/osv-scanner/supported-languages-and-lockfiles/)).

## Python's own library

| Area | Fact | Source |
| --- | --- | --- |
| XML | The entity attacks need an Expat older than 2.7.2. Run: CPython 3.15.3 from uv has 2.11.0. | [docs](https://docs.python.org/3/library/xml.html#xml-security) |
| `tarfile` | Since 3.14, `extractall` uses the `data` filter, which refuses a path outside the folder. `filter="fully_trusted"` turns that off. | [docs](https://docs.python.org/3/library/tarfile.html#extraction-filters) |
| Text files | Since 3.15, `open` reads and writes UTF-8 whatever the system's locale says. | [What's New](https://docs.python.org/3/whatsnew/3.15.html) |
| Startup files | Since 3.15, a file `<name>.start` in `site-packages` names functions (`pkg.mod:callable`) that run each time Python starts, whether the program imports the package or not. `-S` turns that off. A line in a `.pth` file that starts with `import` still runs too, unless a `.start` file of the same name is there. So an installed package can run code before yours: look for both in a new dependency. | [What's New](https://docs.python.org/3/whatsnew/3.15.html#pep-829-package-startup-configuration-files), [`site`](https://docs.python.org/3/library/site.html) |
| Template strings | A function that takes a t-string gets the text and the values apart. psycopg 3.3 runs `cursor.execute(t"... WHERE id = {id}")` with `id` as a parameter. | [psycopg](https://www.psycopg.org/psycopg3/docs/basic/tstrings.html) |

## Uvicorn's timeouts

- Uvicorn 0.58.0 has no option for how long a request's header may take (`uvicorn/main.py:255-335`). `--timeout-keep-alive`, 5 seconds by default, counts only while a connection waits for its next request.
- Run: a client that sent `GET /healthz HTTP/1.1` and half a header still had its connection 20 seconds later, with a keep-alive of 5 seconds. A public service needs a reverse proxy in front that buffers the request and has a header timeout, such as nginx's [`client_header_timeout`](https://nginx.org/en/docs/http/ngx_http_core_module.html#client_header_timeout).
- The keep-alive has to outlast the one of the load balancer: 60 seconds in an [AWS ALB](https://docs.aws.amazon.com/elasticloadbalancing/latest/application/edit-load-balancer-attributes.html) and in [nginx](https://nginx.org/en/docs/http/ngx_http_upstream_module.html#keepalive_timeout). AWS: "We also recommend that you configure the idle timeout of your application to be larger than the idle timeout configured for the load balancer."
