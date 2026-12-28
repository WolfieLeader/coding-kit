# Libraries for each job

What does each common job in a Python service, as of 2026-12-28. Snapshot basis and method: [README.md](README.md). "Advisories (2026)" is the number of GitHub advisories, and how many of them are from 2026.

The kit's choices, with their reasons, are in [kits/python/picks.yaml](../../kits/python/picks.yaml).

## HTTP frameworks

| Framework | Version (date) | License | Downloads, last week | Advisories (2026) |
| --- | --- | --- | ---: | ---: |
| [FastAPI](https://pypi.org/project/fastapi/) | 0.169.1 (2026-12-27) | MIT | 135,217,323 | 1 (0) |
| [Flask](https://pypi.org/project/flask/) | 3.1.3 (2026-02-19) | BSD-3-Clause | 32,565,766 | 5 (1) |
| [Django](https://pypi.org/project/django/) | 6.1.4 (2026-12-02) | BSD-3-Clause | 12,285,603 | 179 (43) |
| [Litestar](https://pypi.org/project/litestar/) | 2.25.0 (2026-10-18) | MIT | 464,628 | 9 (5) |
| [Starlette](https://pypi.org/project/starlette/) | 1.11.2 (2026-12-19) | BSD-3-Clause | 200,870,066 | 10 (5) |

- FastAPI is built on Starlette and Pydantic, and writes an OpenAPI document from the types of the handlers ([README](https://github.com/fastapi/fastapi#readme)). An advisory in Starlette reaches FastAPI too.
- FastAPI is still at 0.x. A new minor version may break code, and a patch version may not ([docs](https://fastapi.tiangolo.com/deployment/versions/)).

## Application servers

| Server | Version (date) | License | Downloads, last week | Advisories (2026) |
| --- | --- | --- | ---: | ---: |
| [Uvicorn](https://pypi.org/project/uvicorn/) | 0.58.0 (2026-12-16) | BSD-3-Clause | 192,381,293 | 2 (0) |
| [Gunicorn](https://pypi.org/project/gunicorn/) | 27.0.1 (2026-11-12) | MIT | 25,588,908 | 3 (0) |
| [Granian](https://pypi.org/project/granian/) | 2.8.10 (2026-12-03) | BSD-3-Clause | 2,118,556 | 2 (2) |
| [Hypercorn](https://pypi.org/project/hypercorn/) | 0.18.0 (2025-11-08) | MIT | 1,559,031 | 0 (0) |

- `fastapi dev` and `fastapi run` start Uvicorn ([README](https://github.com/fastapi/fastapi#readme)).

## HTTP clients

| Client | Version (date) | License | Downloads, last week | Advisories (2026) |
| --- | --- | --- | ---: | ---: |
| [httpx](https://pypi.org/project/httpx/) | 0.29.0 (2026-11-26) | BSD-3-Clause | 231,959,970 | 1 (0) |
| [httpx2](https://pypi.org/project/httpx2/) | 2.18.3 (2026-12-28) | BSD-3-Clause | 139,672,171 | 5 (5) |
| [requests](https://pypi.org/project/requests/) | 2.34.2 (2026-05-14) | Apache-2.0 | 334,705,747 | 8 (1) |
| [aiohttp](https://pypi.org/project/aiohttp/) | 3.14.5 (2026-10-11) | Apache-2.0 AND MIT | 130,389,385 | 64 (49) |
| [urllib3](https://pypi.org/project/urllib3/) | 2.8.1 (2026-12-15) | MIT | 386,345,521 | 22 (6) |
| [niquests](https://pypi.org/project/niquests/) | 3.21.6 (2026-12-21) | Apache-2.0 | 432,938 | 0 (0) |

- **Deadlines.** httpx raises after 5 seconds of network silence unless told otherwise ([docs](https://www.python-httpx.org/advanced/timeouts/)). "By default, requests do not time out unless a timeout value is set explicitly" ([requests](https://requests.readthedocs.io/en/latest/user/advanced/#timeouts)).
- **httpx2** is a fork of httpx by Pydantic, first uploaded on 2026-05-11: "With HTTPX itself seeing limited activity recently, Pydantic is picking up stewardship under the HTTPX2 name" ([README](https://github.com/pydantic/httpx2#readme)). httpx 0.29.0 came out later, on 2026-11-26.
- **Starlette 1.11.2** prefers `httpx2` in its `TestClient`, and warns that httpx there is deprecated ([testclient.py L26-L42](https://github.com/Kludex/starlette/blob/1.11.2/starlette/testclient.py#L26-L42)).
- **Ruff 0.17.8** knows `httpx` in `S113`, `S501` and `ASYNC210`. Run: the three are silent on the same code with `httpx2`.

## Checking data

| Library | Version (date) | License | Downloads, last week | Advisories (2026) |
| --- | --- | --- | ---: | ---: |
| [Pydantic](https://pypi.org/project/pydantic/) | 2.14.4 (2026-11-19) | MIT | 314,056,120 | 2 (0) |
| [attrs](https://pypi.org/project/attrs/) | 26.1.0 (2026-03-19) | MIT | 242,328,401 | 0 (0) |
| [marshmallow](https://pypi.org/project/marshmallow/) | 4.4.0 (2026-11-04) | MIT | 17,480,018 | 2 (0) |
| [msgspec](https://pypi.org/project/msgspec/) | 0.23.0 (2026-11-28) | BSD-3-Clause | 10,207,576 | 0 (0) |

- Pydantic 2.14.0 is the first version that supports Python 3.15, and it fixes two advisories ([release](https://github.com/pydantic/pydantic/releases/tag/v2.14.0)).
- [pydantic-settings](https://pypi.org/project/pydantic-settings/) 2.16.4 (2026-12-03, 135,967,001 downloads) reads the environment and `.env` files into a Pydantic model.

## PostgreSQL

| Driver | Version (date) | License | Downloads, last week | Advisories (2026) |
| --- | --- | --- | ---: | ---: |
| [psycopg](https://pypi.org/project/psycopg/) | 3.3.11 (2026-12-23) | LGPL-3.0-only | 60,785,346 | 0 (0) |
| [asyncpg](https://pypi.org/project/asyncpg/) | 0.32.0 (2026-10-06) | Apache-2.0 | 39,586,661 | 1 (0) |
| [pg8000](https://pypi.org/project/pg8000/) | 1.31.8 (2026-12-03) | BSD-3-Clause | 13,687,624 | 1 (0) |
| [psycopg2](https://pypi.org/project/psycopg2/) | 2.9.13 (2026-09-09) | LGPL with exceptions | 11,869,185 | 0 (0) |

- psycopg 3 has a sync and an async connection. Its docs list the [differences from psycopg2](https://www.psycopg.org/psycopg3/docs/basic/from_pg2.html): the values go to the server beside the query, not inside it.
- psycopg 3.3 takes a t-string as a query, and sends its values as parameters ([docs](https://www.psycopg.org/psycopg3/docs/basic/tstrings.html)).

| Object mapper | Version (date) | License | Downloads, last week | Advisories (2026) |
| --- | --- | --- | ---: | ---: |
| [SQLAlchemy](https://pypi.org/project/sqlalchemy/) | 2.1.10 (2026-12-04) | MIT | 106,783,518 | 3 (0) |
| [Peewee](https://pypi.org/project/peewee/) | 4.5.5 (2026-12-27) | not stated | 10,968,277 | 0 (0) |
| [SQLModel](https://pypi.org/project/sqlmodel/) | 0.0.53 (2026-12-26) | MIT | 6,472,450 | 0 (0) |
| [Tortoise ORM](https://pypi.org/project/tortoise-orm/) | 1.2.0 (2026-12-19) | Apache-2.0 | 154,700 | 1 (0) |

- SQLAlchemy runs on psycopg 3 for sync and async code alike, as `postgresql+psycopg` ([docs](https://docs.sqlalchemy.org/en/21/dialects/postgresql.html#module-sqlalchemy.dialects.postgresql.psycopg)). SQLModel is built on SQLAlchemy and Pydantic.

## Logs

| Library | Version (date) | License | Downloads, last week | Advisories (2026) |
| --- | --- | --- | ---: | ---: |
| [structlog](https://pypi.org/project/structlog/) | 26.1.0 (2026-06-06) | MIT OR Apache-2.0 | 29,940,983 | 0 (0) |
| [Loguru](https://pypi.org/project/loguru/) | 0.8.0 (2026-11-11) | MIT | 24,251,553 | 1 (0) |

## Tests

| Library | Version (date) | License | Downloads, last week | Advisories (2026) |
| --- | --- | --- | ---: | ---: |
| [pytest](https://pypi.org/project/pytest/) | 9.2.0 (2026-10-27) | MIT | 252,682,372 | 1 (1) |
| [Hypothesis](https://pypi.org/project/hypothesis/) | 6.179.0 (2026-12-25) | MPL-2.0 | 23,448,691 | 0 (0) |

- pytest 9.0 added `pytest.toml`, a native `[tool.pytest]` table and a `strict` option ([docs](https://docs.pytest.org/en/stable/reference/customize.html)).

## Command lines

| Library | Version (date) | License | Downloads, last week | Advisories (2026) |
| --- | --- | --- | ---: | ---: |
| [Typer](https://pypi.org/project/typer/) | 0.30.2 (2026-12-28) | MIT | 74,571,559 | 0 (0) |
| [Click](https://pypi.org/project/click/) | 8.5.1 (2026-11-06) | BSD-3-Clause | 275,692,412 | 0 (0) |
| [Cyclopts](https://pypi.org/project/cyclopts/) | 5.10.0 (2026-12-24) | Apache-2.0 | 36,639,153 | 0 (0) |

## JSON

| Library | Version (date) | License | Downloads, last week | Advisories (2026) |
| --- | --- | --- | ---: | ---: |
| [orjson](https://pypi.org/project/orjson/) | 3.13.0 (2026-10-07) | MPL-2.0 AND (Apache-2.0 OR MIT) | 39,737,843 | 6 (5) |
| [ujson](https://pypi.org/project/ujson/) | 6.1.0 (2026-11-03) | BSD-3-Clause AND TCL | 5,617,138 | 8 (5) |

- ujson "has been put into a *maintenance-only* mode", and its README points to orjson ([README](https://github.com/ultrajson/ultrajson#readme)).

## Packages that are gone

- setuptools 82.0.0 (2026-02-08) removed `pkg_resources`. Its changelog names `importlib.resources` and `importlib.metadata` in its place ([history](https://setuptools.pypa.io/en/stable/history.html)).
