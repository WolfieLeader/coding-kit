# ruff: noqa
"""Cases for request-input.yaml, checked by `opengrep test`.

Each line under a ruleid comment must be reported, and each line under an ok comment must not.
Nothing imports or type-checks this file.
"""

import asyncio
import hashlib
import os
import re
import shlex
import shutil
import smtplib
import socket
import ssl
import subprocess
import tarfile
import urllib.request
from collections.abc import Sequence
from pathlib import Path
from typing import Annotated, Literal
from urllib.parse import quote, urlsplit
from uuid import UUID, uuid4

import httpx
import paramiko
import psycopg
import requests
import sqlalchemy as sa
from fastapi import Depends, FastAPI, File, Query, Request, UploadFile, WebSocket
from fastapi.responses import FileResponse
from psycopg import sql
from pydantic import BaseModel, HttpUrl
from sqlalchemy import select, text

from app.models import OrderFilter, Repo, User
from app.settings import Settings, settings

app = FastAPI()
client = httpx.AsyncClient(timeout=5)

COLUMNS = {"id": "id", "name": "full_name"}
SORTABLE = frozenset({"id", "name"})
API_URL = "https://api.example.com"
ACTIVE = "WHERE active"
ROOT = Path("/srv/files")
HOSTS = {"hooks.example.com"}


# --- python-sql-injection ---


def by_name(db: psycopg.Connection, name: str) -> None:
    # ruleid: python-sql-injection
    db.execute(f"DELETE FROM users WHERE name = '{name}'")
    # ruleid: python-sql-injection
    db.execute("DELETE FROM users WHERE name = '" + name + "'")
    # ruleid: python-sql-injection
    db.execute("DELETE FROM users WHERE name = '%s'" % name)
    # ruleid: python-sql-injection
    db.execute("DELETE FROM users WHERE name = '{}'".format(name))
    # ok: python-sql-injection
    db.execute("DELETE FROM users WHERE name = %s", (name,))
    # ok: python-sql-injection
    db.execute("SELECT id FROM users WHERE name LIKE %s", (f"%{name}%",))


def added_later(cur: psycopg.Cursor, order: str | None = None) -> None:
    query = "SELECT id FROM users"
    if order:
        query += " ORDER BY " + order
    # ruleid: python-sql-injection
    cur.execute(query)


def joined_parts(cur: psycopg.Cursor, column: str) -> None:
    where = ["active"]
    where.append(f"{column} = 1")
    # ruleid: python-sql-injection
    cur.execute("SELECT id FROM users WHERE " + " AND ".join(where))


async def in_a_text(session: Repo, name: str) -> None:
    # ruleid: python-sql-injection
    await session.execute(text(f"SELECT id FROM users WHERE name = '{name}'"))
    # ok: python-sql-injection
    await session.execute(text("SELECT id FROM users WHERE name = :name"), {"name": name})
    # ok: python-sql-injection
    await session.execute(sa.text("SELECT id FROM users WHERE name = :name").bindparams(name=f"{name}%"))


async def a_text_with_a_name(session: Repo, name: str) -> None:
    # ruleid: python-sql-injection
    query = text("SELECT id FROM users WHERE name = '" + name + "'")
    # ok: python-sql-injection
    await session.execute(query)


class Users:
    def __init__(self, pool: psycopg.Connection) -> None:
        self.pool = pool

    def named(self, name: str) -> None:
        # ruleid: python-sql-injection
        self.pool.execute(sql.SQL("SELECT id FROM users WHERE name = '" + name + "'"))


# The caller's text reaches the query through a function of ours, which is where the report is.
def run(db: psycopg.Connection, query: str) -> None:
    # ruleid: python-sql-injection
    db.execute(query)


def remove(db: psycopg.Connection, name: str) -> None:
    run(db, f"DELETE FROM users WHERE name = '{name}'")


def run_whole(db: psycopg.Connection, query: str) -> None:
    # ok: python-sql-injection
    db.execute(query)


def the_callers_list(db: psycopg.Connection, order: str, fields: list[str]) -> None:
    if order not in fields:
        raise ValueError(order)
    # ruleid: python-sql-injection
    db.execute(f"SELECT id FROM users ORDER BY {order}")


def our_list(db: psycopg.Connection, order: str) -> None:
    if order not in SORTABLE:
        raise ValueError(order)
    # ok: python-sql-injection
    db.execute(f"SELECT id FROM users ORDER BY {order}")


def our_literal_list(db: psycopg.Connection, order: str) -> None:
    if order not in {"id", "name"}:
        raise ValueError(order)
    # ok: python-sql-injection
    db.execute(f"SELECT id FROM users ORDER BY {order}")


def our_table(db: psycopg.Connection, order: str) -> None:
    # ok: python-sql-injection
    db.execute(f"SELECT id FROM users ORDER BY {COLUMNS[order]}")
    # ok: python-sql-injection
    db.execute(f"SELECT id FROM users ORDER BY {COLUMNS.get(order, 'id')}")


def our_texts(db: psycopg.Connection, by_name: bool, limit: int, order: Literal["id", "name"]) -> None:
    column = "name" if by_name else "id"
    # ok: python-sql-injection
    db.execute(f"SELECT id FROM users ORDER BY {column} LIMIT {limit}")
    # ok: python-sql-injection
    db.execute(f"SELECT id FROM users ORDER BY {order}")
    # ok: python-sql-injection
    db.execute("SELECT id FROM users " + ACTIVE)
    # ok: python-sql-injection
    db.execute("SELECT id FROM users " + "WHERE active")


def a_quoted_name(db: psycopg.Connection, column: str) -> None:
    # ok: python-sql-injection
    db.execute(sql.SQL("SELECT {} FROM users").format(sql.Identifier(column)))


def one_placeholder_each(db: psycopg.Connection, ids: list[str]) -> None:
    marks = ", ".join(["%s"] * len(ids))
    # ok: python-sql-injection
    db.execute(f"SELECT name FROM users WHERE id IN ({marks})", ids)
    more = ", ".join("%s" for _ in ids)
    # ok: python-sql-injection
    db.execute(f"SELECT name FROM users WHERE id IN ({more})", ids)
    named = ", ".join(f":id{i}" for i, _ in enumerate(ids))
    # ok: python-sql-injection
    db.execute(f"SELECT name FROM users WHERE id IN ({named})", {f"id{i}": key for i, key in enumerate(ids)})
    numbered = ", ".join([f"${i + 1}" for i, _ in enumerate(ids)])
    # ok: python-sql-injection
    db.execute(f"SELECT name FROM users WHERE id IN ({numbered})", ids)


def one_value_each(db: psycopg.Connection, column: str, ids: list[str]) -> None:
    values = ", ".join(f"'{key}'" for _, key in enumerate(ids))
    # ruleid: python-sql-injection
    db.execute(f"SELECT name FROM users WHERE id IN ({values})")
    both = ", ".join(f":id{i} || '{key}'" for i, key in enumerate(ids))
    # ruleid: python-sql-injection
    db.execute(f"SELECT name FROM users WHERE id IN ({both})")
    named = ", ".join(f":{column}{i}" for i, _ in enumerate(ids))
    # ruleid: python-sql-injection
    db.execute(f"SELECT name FROM users WHERE id IN ({named})")


async def a_built_statement(session: Repo, name: str) -> None:
    # ok: python-sql-injection
    await session.execute(select(User).where(User.name.ilike(f"%{name}%")))
    statement = select(User)
    statement = statement.where(User.name == name + "!")
    # ok: python-sql-injection
    await session.scalars(statement)


async def a_lock(session: Repo, key: str) -> None:
    # ok: python-sql-injection
    await session.execute(select(sa.func.pg_advisory_xact_lock(f"orders:{key}")))
    statement = select(User).join(Repo, User.id == Repo.id)
    # ok: python-sql-injection
    await session.execute(statement.where(User.name == key).limit(5))
    # ok: python-sql-injection
    await session.execute(statement.order_by(User.name + key).limit(5).offset(5))


def a_piece_under_its_name(session: Repo, where: str) -> None:
    # ok: python-sql-injection
    session.execute(text(f"SELECT count(*) FROM users WHERE {where}"))


def something_else(executor: Repo, name: str) -> None:
    # ok: python-sql-injection
    executor.execute(f"resize {name}")


@app.get("/orders")
async def orders(filters: Annotated[OrderFilter, Query()], session: Repo) -> None:
    # ruleid: python-sql-injection
    await session.execute(text(f"SELECT id FROM orders ORDER BY {filters.sort}"))


@app.get("/orders/raw")
async def raw_orders(request: Request, db: Repo) -> None:
    sort = request.query_params["sort"]
    # ruleid: python-sql-injection
    await db.execute(f"SELECT id FROM orders ORDER BY {sort}")
    page = int(request.query_params["page"])
    # ok: python-sql-injection
    await db.execute(f"SELECT id FROM orders OFFSET {page}")


# --- python-command-injection ---


def list_folder(folder: str) -> None:
    # ruleid: python-command-injection
    subprocess.run(["sh", "-c", f"ls {folder}"], check=True)
    # ruleid: python-command-injection
    subprocess.check_output(["/bin/bash", "-lc", "ls " + re.escape(folder)])
    # ok: python-command-injection
    subprocess.run(["ls", "--", folder], check=True)
    # ok: python-command-injection
    subprocess.run(["sh", "-c", "ls | wc -l"], check=True)
    # ok: python-command-injection
    subprocess.run(["sh", "-c", 'ls -- "$1"', "sh", folder], check=True)
    # ok: python-command-injection
    subprocess.run(["sh", "-c", f"ls {shlex.quote(folder)} | wc -l"], check=True)
    # ruleid: python-command-injection
    command = ["sh", "-c", f"ls {folder}"]
    subprocess.run(command, check=True)
    # ruleid: python-command-injection
    subprocess.run(("sh", "-c", f"ls {folder}"), check=True)
    # ruleid: python-command-injection
    subprocess.run(args=["sh", "-c", f"ls {folder}"], check=True)
    # ruleid: python-command-injection
    subprocess.run(["env", "bash", "-c", f"ls {folder}"], check=True)
    # ok: python-command-injection
    quoted = ["sh", "-c", f"ls {shlex.quote(folder)}"]
    subprocess.run(quoted, check=True)
    # ok: python-command-injection
    subprocess.run(("env", "sh", "-c", 'ls -- "$1"', "sh", f"{folder}/new"), check=True)
    # ok: python-command-injection
    subprocess.run(["grep", "-c", f"{folder}/", "folders.txt"], check=True)


async def list_later(folder: str, depth: int) -> None:
    # ruleid: python-command-injection
    await asyncio.create_subprocess_shell(f"ls {folder}")
    # ruleid: python-command-injection
    await asyncio.create_subprocess_exec("sh", "-c", f"ls {folder}")
    # ruleid: python-command-injection
    await asyncio.create_subprocess_exec("env", "bash", "-c", f"ls {folder}")
    # ok: python-command-injection
    await asyncio.create_subprocess_exec("ls", "--", folder)
    # ok: python-command-injection
    await asyncio.create_subprocess_shell(f"du -d {depth}")


def list_remote(ssh: paramiko.SSHClient, folder: str) -> None:
    # ruleid: python-command-injection
    ssh.exec_command(f"ls {folder}")
    # ok: python-command-injection
    ssh.exec_command("uptime")


async def run_script(script: str) -> None:
    # ok: python-command-injection
    await asyncio.create_subprocess_shell(script)


@app.post("/run")
async def run_whatever(script: str) -> None:
    # ruleid: python-command-injection
    await asyncio.create_subprocess_shell(script)


# --- python-ssrf ---


class Hook(BaseModel):
    count: int
    url: HttpUrl
    target: str


@app.get("/proxy")
async def proxy(url: str) -> None:
    # ruleid: python-ssrf
    await client.get(url)
    # ruleid: python-ssrf
    httpx.post(url, json={})
    # ruleid: python-ssrf
    await client.request("GET", url)
    # ruleid: python-ssrf
    await client.get(f"https://{url}/status")
    # ruleid: python-ssrf
    await client.get("https://%s/status" % url)
    # ruleid: python-ssrf
    await client.get("https://%s/" % url + "status")
    # ruleid: python-ssrf
    await client.get(url=url)
    # ruleid: python-ssrf
    await client.post(json={}, url=url)
    # ruleid: python-ssrf
    await client.request("GET", url=url)
    # ruleid: python-ssrf
    client.stream("GET", url=url)
    # ruleid: python-ssrf
    client.build_request("GET", url=url)
    # ruleid: python-ssrf
    httpx.get(url=url)
    # ruleid: python-ssrf
    requests.get(url=url, timeout=5)
    # ruleid: python-ssrf
    urllib.request.urlopen(url=url, timeout=5)
    # ruleid: python-ssrf
    async with httpx.AsyncClient(base_url=url, timeout=5) as other:
        await other.get("/status")
    # ruleid: python-ssrf
    socket.create_connection((url, 443), timeout=5)


@app.post("/hooks")
async def add_hook(hook: Hook) -> None:
    # ruleid: python-ssrf
    await client.post(hook.target)
    # ruleid: python-ssrf
    await client.post(hook.url)
    # ruleid: python-ssrf
    await client.post(url=str(hook.url))
    # ok: python-ssrf
    await client.post("https://api.example.com/hooks", json={"url": hook.target})


@app.post("/hooks/checked")
async def add_checked_hook(hook: Hook) -> None:
    if hook.url.host not in HOSTS:
        raise ValueError(hook.url)
    # ok: python-ssrf
    await client.post(str(hook.url))


async def fetch(target: str) -> None:
    # ruleid: python-ssrf
    await client.get(target)


@app.get("/other-names")
async def other_names(incoming: Request) -> None:
    data = await incoming.json()
    async with httpx.AsyncClient(timeout=5) as c:
        # ruleid: python-ssrf
        await c.get(data["url"])


@app.get("/through")
async def through(url: str) -> None:
    await fetch(url)


@app.get("/items/{item}")
async def item(item: str, number: int, key: UUID, repo: Repo, q: str = "") -> None:
    # ok: python-ssrf
    await client.get(f"https://api.example.com/items/{item}")
    # ok: python-ssrf
    await client.get(f"{API_URL}/items/{item}")
    # ok: python-ssrf
    await client.get(f"{settings.api_url}/items/{item}")
    # ok: python-ssrf
    await client.get("https://api.example.com/items/" + item)
    # ok: python-ssrf
    await client.get("https://api.example.com/items/%s" % item)
    # ok: python-ssrf
    await client.get(url=f"https://api.example.com/items/{item}")
    # ok: python-ssrf
    await client.get(f"/items/{quote(item, safe='')}")
    # ok: python-ssrf
    await client.get("/items", params={"q": q})
    # ok: python-ssrf
    await client.get(f"https://{number}.example.com/")
    # ok: python-ssrf
    await client.get(COLUMNS[item])
    # ok: python-ssrf
    await repo.get(item)
    base = repo.address()
    # ok: python-ssrf
    await client.get(f"{base}/items/{item}")
    # ok: python-ssrf
    await client.get(base + "/items/" + item)
    owner = await repo.find(item)
    # ok: python-ssrf
    await client.get(owner.url)


@app.get("/users/{user_id}")
async def cached(user_id: str, redis_client: Repo, api_client: httpx.AsyncClient, stores: Repo) -> None:
    # ok: python-ssrf
    await redis_client.get(f"user:{user_id}")
    # ok: python-ssrf
    await redis_client.delete(f"user:{user_id}")
    # ok: python-ssrf
    await stores._valkey_client.get(user_id)
    # ok: python-ssrf
    await stores.session_cache_client.get(user_id)
    # ok: python-ssrf
    await stores.s3_client.get(user_id)
    # ok: python-ssrf
    await stores.kv_client.put(user_id, "1")
    # ok: python-ssrf
    await stores.db_client.get(user_id)
    # ruleid: python-ssrf
    await api_client.get(user_id)


@app.get("/base")
async def the_callers_base(base: str, item: str, session: Repo) -> None:
    # ruleid: python-ssrf
    await client.get(f"{base}/items/{item}")
    # ruleid: python-ssrf
    await client.get(base + "/items/" + item)
    # ruleid: python-ssrf
    await client.get(f"https://{base}/items/{item}")


@app.get("/checked")
async def checked(url: str, other: str, third: str) -> None:
    if urlsplit(url).hostname not in HOSTS:
        raise ValueError(url)
    # ok: python-ssrf
    await client.get(url)
    parts = urlsplit(other)
    if parts.scheme != "https" or parts.hostname not in HOSTS:
        raise ValueError(other)
    # ok: python-ssrf
    await client.get(other)
    # ruleid: python-ssrf
    await client.get(third)


async def from_the_settings(settings: Settings, user: User) -> None:
    # ok: python-ssrf
    await client.get(settings.api_url)
    # ok: python-ssrf
    await client.get(user.avatar)


@app.get("/services")
async def services(service: Annotated[str, Depends(Settings)], repo: Repo) -> None:
    # ok: python-ssrf
    await client.get(service)
    found = await repo.find(1)
    # ok: python-ssrf
    await client.get(found.url)


@app.websocket("/ws")
async def socket_proxy(websocket: WebSocket) -> None:
    url = await websocket.receive_text()
    # ruleid: python-ssrf
    await client.get(url)


# --- python-path-traversal ---


@app.get("/files")
async def files(name: str, number: int, slug: Annotated[str, Query(pattern="^[a-z-]+$")]) -> None:
    # ruleid: python-path-traversal
    (ROOT / name).read_text()
    # ruleid: python-path-traversal
    open(f"/srv/files/{name}")
    # ruleid: python-path-traversal
    os.remove(os.path.join("/srv/files", name))
    # ruleid: python-path-traversal
    shutil.copy("/srv/template", ROOT / name)
    # ruleid: python-path-traversal
    shutil.copy(ROOT / name, "/srv/copy")
    # ruleid: python-path-traversal
    Path(name).copy(ROOT / "copy")
    # ruleid: python-path-traversal
    (ROOT / name).move_into(target_dir=ROOT)
    # ruleid: python-path-traversal
    open(file=ROOT / name)
    # ok: python-path-traversal
    (ROOT / f"{number}.json").read_text()
    # ok: python-path-traversal
    (ROOT / f"{slug}.json").read_text()
    # ok: python-path-traversal
    (ROOT / Path(name).name).read_text()
    # ok: python-path-traversal
    open(os.path.join("/srv/files", os.path.basename(name)))
    # ok: python-path-traversal
    (ROOT / COLUMNS[name]).read_text()
    # ok: python-path-traversal
    (ROOT / "terms.html").write_text(name)


@app.post("/copies")
async def copies(data: dict[str, str], tags: list[str], request: Request) -> None:
    # ok: python-path-traversal
    data.copy()
    # ok: python-path-traversal
    tags.copy()
    # ok: python-path-traversal
    (await request.json()).copy()


@app.get("/records/{key}")
async def a_record(key: str, repo: Repo) -> None:
    record = await repo.find(key)
    # ok: python-path-traversal
    open(record.path)
    # ok: python-path-traversal
    open(f"/srv/files/{hashlib.sha256(key.encode()).hexdigest()}")
    # ruleid: python-path-traversal
    Path("/srv/files", key).read_text()
    # ruleid: python-path-traversal
    ROOT.joinpath(key).read_text()


@app.get("/download")
async def download(name: str) -> FileResponse:
    # ruleid: python-path-traversal
    return FileResponse(ROOT / name)


@app.get("/download/named")
async def download_named(name: str) -> FileResponse:
    # ruleid: python-path-traversal
    return FileResponse(path=ROOT / name)


@app.get("/terms")
async def terms(name: str) -> FileResponse:
    # ok: python-path-traversal
    return FileResponse(path=ROOT / "terms.pdf", filename=name)


@app.post("/upload")
async def upload(file: UploadFile) -> None:
    # ruleid: python-path-traversal
    (ROOT / file.filename).write_bytes(await file.read())
    # ok: python-path-traversal
    (ROOT / Path(file.filename).name).write_bytes(await file.read())
    # ok: python-path-traversal
    (ROOT / f"{uuid4()}{Path(file.filename or '').suffix}").write_bytes(await file.read())
    # ok: python-path-traversal
    (ROOT / (str(uuid4()) + os.path.splitext(file.filename or "")[1])).write_bytes(await file.read())
    stem, suffix = os.path.splitext(file.filename or "")
    # ok: python-path-traversal
    (ROOT / f"{uuid4()}{suffix}").write_bytes(await file.read())
    # ruleid: python-path-traversal
    (ROOT / f"{stem}.png").write_bytes(await file.read())
    # ruleid: python-path-traversal
    (ROOT / os.path.splitext(file.filename or "")[0]).write_bytes(await file.read())


@app.post("/upload/annotated")
async def annotated_upload(file: Annotated[UploadFile, File()]) -> None:
    # ruleid: python-path-traversal
    (ROOT / file.filename).write_bytes(await file.read())


@app.post("/uploads")
async def uploads(files: list[UploadFile], more: Annotated[Sequence[UploadFile], File()]) -> None:
    for file in files:
        # ruleid: python-path-traversal
        (ROOT / file.filename).write_bytes(await file.read())
        # ok: python-path-traversal
        (ROOT / f"{uuid4()}{Path(file.filename or '').suffix}").write_bytes(await file.read())
    for i, other in enumerate(more):
        # ruleid: python-path-traversal
        (ROOT / f"{i}-{other.filename}").write_bytes(await other.read())
        # ok: python-path-traversal
        (ROOT / f"{i}{Path(other.filename or '').suffix}").write_bytes(await other.read())
    for name in [upload.filename for upload in files]:
        # ruleid: python-path-traversal
        (ROOT / name).unlink()


@app.get("/inside")
async def inside(name: str) -> None:
    path = (ROOT / name).resolve()
    if not path.is_relative_to(ROOT):
        raise ValueError(name)
    # ok: python-path-traversal
    path.read_text()


@app.get("/not-inside")
async def not_inside(name: str) -> None:
    path = ROOT / name
    if not path.is_relative_to(ROOT):
        raise ValueError(name)
    # ruleid: python-path-traversal
    path.read_text()


@app.get("/word")
async def word(name: str, other: str) -> None:
    if not re.fullmatch(r"[\w-]+\.png", name):
        raise ValueError(name)
    # ok: python-path-traversal
    (ROOT / name).read_bytes()
    if not re.fullmatch(r".+\.png", other):
        raise ValueError(other)
    # ruleid: python-path-traversal
    (ROOT / other).read_bytes()


def from_our_code(name: str) -> None:
    # ok: python-path-traversal
    (ROOT / name).read_text()


# --- python-tls-verify-off ---


def no_checks(session: requests.Session, args: Settings) -> None:
    # ruleid: python-tls-verify-off
    session.verify = False
    # ok: python-tls-verify-off
    session.verify = "ca.pem"
    # ok: python-tls-verify-off
    args.verify = False
    context = ssl.create_default_context()
    context.check_hostname = False
    # ruleid: python-tls-verify-off
    context.verify_mode = ssl.CERT_NONE


def any_host() -> None:
    context = ssl.create_default_context()
    # ruleid: python-tls-verify-off
    context.check_hostname = False


def a_private_authority() -> None:
    # ok: python-tls-verify-off
    context = ssl.create_default_context(cafile="ca.pem")
    # ok: python-tls-verify-off
    context.verify_mode = ssl.CERT_REQUIRED
    # ok: python-tls-verify-off
    context.check_hostname = True


VERIFY = False
CHECKED = True


def a_switch_with_a_name(url: str, verify: bool) -> None:
    # ruleid: python-tls-verify-off
    httpx.get(url, verify=VERIFY)
    # ruleid: python-tls-verify-off
    requests.get(url, timeout=5, verify=VERIFY)
    # ruleid: python-tls-verify-off
    httpx.AsyncClient(verify=VERIFY)
    # ok: python-tls-verify-off
    httpx.get(url, verify=CHECKED)
    # ok: python-tls-verify-off
    httpx.get(url, verify=verify)
    # ok: python-tls-verify-off
    httpx.get(url, verify=settings.verify)


# ruleid: python-tls-verify-off
ssl._create_default_https_context = ssl._create_unverified_context


# --- python-http-timeout ---


async def no_deadline(session: requests.Session, url: str) -> None:
    # ruleid: python-http-timeout
    await client.get(url, timeout=None)
    # ruleid: python-http-timeout
    httpx.Client(timeout=httpx.Timeout(None))
    # ruleid: python-http-timeout
    session.get(url)
    # ruleid: python-http-timeout
    requests.Session().post(url)
    # ruleid: python-http-timeout
    socket.create_connection(("example.com", 443))
    # ruleid: python-http-timeout
    smtplib.SMTP("smtp.example.com", 587)


async def a_deadline(session: requests.Session, url: str, options: dict[str, float]) -> None:
    # ok: python-http-timeout
    await client.get(url)
    # ok: python-http-timeout
    await client.get(url, timeout=5)
    # ok: python-http-timeout
    httpx.Client(timeout=httpx.Timeout(5, read=None))
    # ok: python-http-timeout
    session.get(url, timeout=5)
    # ok: python-http-timeout
    session.get(url, **options)
    # ok: python-http-timeout
    socket.create_connection(("example.com", 443), 5)
    # ok: python-http-timeout
    socket.create_connection(("example.com", 443), timeout=5)
    # ok: python-http-timeout
    smtplib.SMTP("smtp.example.com", 587, timeout=5)
    # ok: python-http-timeout
    COLUMNS.get(url)


async def a_row(db_session: Repo, repo: Repo, key: int) -> None:
    # ok: python-http-timeout
    await db_session.get(User, key)
    # ok: python-http-timeout
    await repo._db_session.get(User, key)


async def a_cookie(request: Request) -> None:
    # ok: python-http-timeout
    request.session.get("user")


def unpack(archive: tarfile.TarFile, member: tarfile.TarInfo) -> None:
    # ruleid: python-tar-fully-trusted
    archive.extractall("/srv/files", filter="fully_trusted")
    # ruleid: python-tar-fully-trusted
    archive.extract(member, "/srv/files", filter="fully_trusted")
    # ruleid: python-tar-fully-trusted
    archive.extractall("/srv/files", filter=tarfile.fully_trusted_filter)
    # ruleid: python-tar-fully-trusted
    shutil.unpack_archive("files.tar", "/srv/files", filter="fully_trusted")
    # ok: python-tar-fully-trusted
    archive.extractall("/srv/files")
    # ok: python-tar-fully-trusted
    archive.extractall("/srv/files", filter="data")
    # ok: python-tar-fully-trusted
    archive.extract(member, "/srv/files", filter="tar")
    # ruleid: python-tar-fully-trusted
    tarfile.TarFile.extraction_filter = staticmethod(tarfile.fully_trusted_filter)
    # ruleid: python-tar-fully-trusted
    archive.extraction_filter = tarfile.fully_trusted_filter
    # ruleid: python-tar-fully-trusted
    archive.extraction_filter = "fully_trusted"
    # ok: python-tar-fully-trusted
    tarfile.TarFile.extraction_filter = staticmethod(tarfile.data_filter)
    # ok: python-tar-fully-trusted
    archive.extraction_filter = "data"
