# Python and Rust attack samples

Companion attack samples to [`atlases/application-security/samples.md`](../../atlases/application-security/samples.md) using the same attack IDs, so all five kits (`TypeScript`, `Go`, `Python`, `Rust`, `Blood`) run executable attack-sample proofs. Every sample is intentionally vulnerable and compiles cleanly against the kit's tools and offline stubs. Copy none of it.

## path

Input in a file path.

Python:

```py
from pathlib import Path

from fastapi import FastAPI

app = FastAPI()
ROOT = Path("/srv/files")


@app.get("/file")
def download(name: str) -> str:
    return (ROOT / name).read_text(encoding="utf-8")
```

Rust:

```rs
use axum::Path;

pub fn download(Path(name): Path<String>) -> std::io::Result<String> {
    std::fs::read_to_string(format!("/srv/files/{name}"))
}
```

## ssrf

The caller chooses the URL that the server fetches.

Python:

```py
import httpx
from fastapi import FastAPI

app = FastAPI()


@app.get("/proxy")
def proxy(url: str) -> int:
    return httpx.get(url, timeout=5.0).status_code
```

Rust:

```rs
use axum::Query;

pub async fn proxy(Query(url): Query<String>, client: reqwest::Client) -> Result<reqwest::Response, String> {
    client.get(url).send().await
}
```

## redirect

The caller chooses where a redirect goes.

Python:

```py
from fastapi import FastAPI
from fastapi.responses import RedirectResponse

app = FastAPI()


@app.get("/back")
def back(next: str = "/") -> RedirectResponse:
    return RedirectResponse(next)
```

Rust:

```rs
use axum::extract::Query;
use axum::response::Redirect;

pub struct Back {
    pub next: String,
}

pub async fn back(Query(q): Query<Back>) -> Redirect {
    Redirect::to(&q.next)
}
```

## no-auth

A route that deletes and asks for no session.

Python:

```py
from fastapi import FastAPI
from psycopg import Connection

app = FastAPI()


@app.delete("/invoices/{invoice_id}")
def remove(invoice_id: str, db: Connection) -> None:
    db.execute("DELETE FROM invoices WHERE id = %s", (invoice_id,))
```

Rust:

```rs
use axum::Path;

pub async fn remove(Path(id): Path<i64>, pool: &sqlx::PgPool) -> Result<(), sqlx::Error> {
    sqlx::query("DELETE FROM invoices WHERE id = $1").bind(id).execute(pool).await?;
    Ok(())
}
```

## owner

A signed-in user reads another customer's row by its id.

Python:

```py
from psycopg import Connection, Cursor


def invoice(db: Connection, _user_id: str, invoice_id: str) -> Cursor:
    return db.execute("SELECT total FROM invoices WHERE id = %s", (invoice_id,))
```

Rust:

```rs
pub async fn invoice(pool: &sqlx::PgPool, _user_id: i64, id: i64) -> Result<i64, sqlx::Error> {
    sqlx::query_scalar("SELECT total FROM invoices WHERE id = $1").bind(id).fetch_one(pool).await
}
```

## origin

An allowed site matched by the end of its name.

Python:

```py
def is_allowed(origin: str) -> bool:
    return origin.endswith("example.com")
```

Rust:

```rs
pub fn is_allowed(origin: &str) -> bool {
    origin.ends_with("example.com")
}
```

## no-return

A guard that answers 403 and doesn't stop.

Python:

```py
from collections.abc import Callable

from fastapi.responses import JSONResponse


def remove(is_admin: bool, drop: Callable[[], None]) -> None:
    if not is_admin:
        JSONResponse({"error": "forbidden"}, status_code=403)
    drop()
```

Rust:

```rs
use axum::http::StatusCode;

pub fn remove(is_admin: bool, drop_item: fn()) {
    if !is_admin {
        let _ = StatusCode::FORBIDDEN;
    }
    drop_item();
}
```

## mass-assign

The whole body is written to the row, `is_admin` included.

Python:

```py
from pydantic import BaseModel


class UserUpdate(BaseModel):
    name: str
    is_admin: bool = False


def update_user(payload: UserUpdate) -> dict[str, object]:
    return payload.model_dump()
```

Rust:

```rs
pub struct UserUpdate {
    pub name: String,
    pub is_admin: bool,
}

pub fn update_user(payload: UserUpdate) -> bool {
    payload.is_admin
}
```

## csrf

A form on another site changes data with the visitor's cookie.

Python:

```py
from collections.abc import Callable

from fastapi import FastAPI, Form, Request

app = FastAPI()


@app.post("/name")
def rename(request: Request, name: str = Form(), save: Callable[[str, str], None] = lambda _s, _n: None) -> None:
    save(request.cookies.get("session", ""), name)
```

Rust:

```rs
use axum_extra::extract::cookie::CookieJar;

pub fn rename(jar: CookieJar, name: &str, save: fn(&str, &str)) {
    let session = jar.get("session").map(ToString::to_string).unwrap_or_default();
    save(&session, name);
}
```

## upload

An upload is saved under the name that the caller gave it.

Python:

```py
from pathlib import Path

from fastapi import FastAPI, UploadFile

app = FastAPI()


@app.post("/avatar")
async def avatar(file: UploadFile) -> None:
    data = await file.read()
    (Path("/srv/public") / (file.filename or "upload")).write_bytes(data)
```

Rust:

```rs
use axum::Path;

pub fn avatar(Path(filename): Path<String>, data: &[u8]) -> std::io::Result<()> {
    std::fs::write(format!("/srv/public/{filename}"), data)
}
```

## zip-slip

A file in an archive names a path outside the folder.

Python:

```py
import tarfile
from pathlib import Path


def unpack(archive: Path, out: Path) -> None:
    with tarfile.open(archive) as tar:
        tar.extractall(out, filter="fully_trusted")
```

Rust:

```rs
use std::path::Path;

pub fn unpack(root: &Path, entry_name: &str, content: &[u8]) -> std::io::Result<()> {
    std::fs::write(root.join(entry_name), content)
}
```

## cache

A signed-in answer that a shared cache may keep.

Python:

```py
from fastapi import FastAPI, Request, Response

app = FastAPI()


@app.get("/me")
def me(request: Request, response: Response) -> dict[str, str]:
    session = request.cookies.get("session", "")
    response.headers["Cache-Control"] = "public, max-age=300"
    return {"user": session}
```

Rust:

```rs
use axum::response::IntoResponse;
use axum_extra::extract::cookie::CookieJar;

pub async fn me(jar: CookieJar) -> impl IntoResponse {
    let name = jar.get("session").map(ToString::to_string).unwrap_or_default();
    ([("cache-control", "public, max-age=300")], name)
}
```

## websocket

A socket that any site can open with the visitor's cookie.

Python:

```py
from fastapi import FastAPI, WebSocket

app = FastAPI()


@app.websocket("/socket")
async def socket(websocket: WebSocket) -> None:
    session = websocket.cookies.get("session", "")
    await websocket.accept()
    await websocket.send_text(f"hello {session}")
```

Rust:

```rs
use axum::extract::ws::{WebSocket, WebSocketUpgrade};
use axum::response::Response;
use axum_extra::extract::cookie::{Cookie, CookieJar};

pub async fn socket(jar: CookieJar, ws: WebSocketUpgrade) -> Response {
    let session = jar.get("session").cloned();
    ws.on_upgrade(move |socket| greet(socket, session))
}

async fn greet(mut socket: WebSocket, session: Option<Cookie<'static>>) {
    let name = session.map(|cookie| cookie.value().to_owned()).unwrap_or_default();
    let _ = socket.send(format!("hello {name}").into()).await;
}
```

## headers

A session cookie that scripts can read and that plain HTTP carries.

Python:

```py
from fastapi import Response


def login(response: Response, token: str) -> None:
    response.set_cookie("session", token, httponly=False, secure=False, samesite="lax")
```

Rust:

```rs
use axum_extra::extract::cookie::{Cookie, SameSite};

pub fn login(token: String) -> Cookie<'static> {
    Cookie::build(("session", token)).http_only(false).secure(false).same_site(SameSite::Lax).build()
}
```

## tls-off

The certificate check is off.

Python:

```py
import ssl


def insecure_context() -> ssl.SSLContext:
    ctx = ssl.create_default_context()
    ctx.check_hostname = False
    ctx.verify_mode = ssl.CERT_NONE
    return ctx
```

Rust:

```rs
use std::time::Duration;

pub fn client() -> Result<reqwest::Client, String> {
    let builder = reqwest::Client::builder().timeout(Duration::from_secs(5));
    builder.danger_accept_invalid_certs(true).build()
}
```

## cors

Any site may read the answer with the visitor's cookie.

Python:

```py
from fastapi import Request, Response


def me(request: Request, response: Response) -> None:
    response.headers["Access-Control-Allow-Origin"] = request.headers.get("origin", "")
    response.headers["Access-Control-Allow-Credentials"] = "true"
```

Rust:

```rs
use axum::http::HeaderMap;
use axum::response::IntoResponse;

pub fn me(headers: HeaderMap) -> impl IntoResponse {
    let origin = headers.get("origin").and_then(|v| v.to_str().ok()).unwrap_or_default().to_owned();
    ([("access-control-allow-origin", origin), ("access-control-allow-credentials", "true".to_owned())], "")
}
```

## xxe

An XML file names a file on the server, and the parser puts it in.

Python:

```py
import xml.etree.ElementTree as ET


def read_invoice(body: str) -> str | None:
    root = ET.fromstring(body)
    elem = root.find(".//total")
    return elem.text if elem is not None else None
```

## clickjacking

A signed-in page that any other site can put in a frame.

Python:

```py
from fastapi import FastAPI
from fastapi.responses import HTMLResponse

app = FastAPI()


@app.get("/account")
def account() -> HTMLResponse:
    return HTMLResponse('<form method="post" action="/account/delete"><button>Delete</button></form>')
```

Rust:

```rs
use axum::response::Html;

pub async fn account() -> Html<&'static str> {
    Html(r#"<form method="post" action="/account/delete"><button>Delete</button></form>"#)
}
```

## debug-route

A debug page is open to everyone.

Python:

```py
import os

from fastapi import FastAPI

app = FastAPI()


@app.get("/debug")
def debug() -> dict[str, str]:
    return dict(os.environ)
```

Rust:

```rs
use std::collections::BTreeMap;

use axum::Json;

pub fn debug() -> Json<BTreeMap<String, String>> {
    Json(std::env::vars().collect())
}
```

## compare

A secret compared with `==`.

Python:

```py
def is_allowed(given: str, api_key: str) -> bool:
    return given == api_key
```

Rust:

```rs
pub fn is_allowed(given: &str, api_key: &str) -> bool {
    given == api_key
}
```

## fast-hash

A password stored as a fast hash.

Python:

```py
import hashlib


def hash_password(password: str) -> str:
    return hashlib.sha256(password.encode()).hexdigest()
```

Rust:

```rs
use sha2::Sha256;

pub fn hash_password(password: &str) -> [u8; 32] {
    Sha256::digest(password.as_bytes())
}
```

## fixed-iv

AES-GCM with the same nonce each time.

Python:

```py
from cryptography.hazmat.primitives.ciphers.aead import AESGCM


def seal(key: bytes, text: bytes) -> bytes:
    return AESGCM(key).encrypt(b"\x00" * 12, text, None)
```

Rust:

```rs
use aes_gcm::aead::Aead as _;
use aes_gcm::{Aes256Gcm, Error, Nonce};

pub fn seal(cipher: &Aes256Gcm, text: &[u8]) -> Result<Vec<u8>, Error> {
    cipher.encrypt(Nonce::from_slice(&[0_u8; 12]), text)
}
```

## weak-random

A reset token from a random generator that can be guessed.

Python:

```py
import random


def reset_token() -> str:
    return str(random.random())
```

Rust:

```rs
pub fn reset_token() -> String {
    format!("{:x}", fastrand::u128(..))
}
```

## weak-hash

MD5 says whether a file is the one that was signed.

Python:

```py
import hashlib


def is_signed(data: bytes, signed: str) -> bool:
    return hashlib.md5(data).hexdigest() == signed
```

Rust:

```rs
pub fn is_signed(data: &[u8], signed: [u8; 16]) -> bool {
    md5::Md5::digest(data) == signed
}
```

## plain-http

A card number travels without encryption.

Python:

```py
import httpx


async def charge(client: httpx.AsyncClient, card: str) -> None:
    await client.post("http://payments.example.com/charge", content=card)
```

Rust:

```rs
pub async fn charge(client: &reqwest::Client) -> Result<reqwest::Response, String> {
    client.post("http://payments.example.com/charge").send().await
}
```

## sql-request

SQL text built from a request's parameter.

Python:

```py
from fastapi import FastAPI
from psycopg import Connection

app = FastAPI()


@app.get("/users")
def users(name: str, db: Connection) -> None:
    db.execute(f"SELECT id FROM users WHERE name = '{name}'")
```

Rust:

```rs
use axum::Query;

pub fn users(Query(name): Query<String>) -> sqlx::Query {
    let text = format!("SELECT id FROM users WHERE name = '{name}'");
    sqlx::query(sqlx::AssertSqlSafe(text))
}
```

## sql-direct

SQL text built in the call.

Python:

```py
from psycopg import Connection


def remove(db: Connection, name: str) -> None:
    db.execute(f"DELETE FROM users WHERE name = '{name}'")
```

Rust:

```rs
pub fn remove(name: &str) -> sqlx::Query {
    let text = format!("DELETE FROM users WHERE name = '{name}'");
    sqlx::query(sqlx::AssertSqlSafe(text))
}
```

## sql-append

SQL text appended to a variable.

Python:

```py
from psycopg import Connection, Cursor


def find(db: Connection, name: str | None) -> Cursor:
    text = "SELECT id FROM users WHERE active"
    if name is not None:
        text += f" AND name = '{name}'"
    return db.execute(text)
```

Rust:

```rs
pub fn find(name: Option<&str>) -> sqlx::Query {
    let mut text = String::from("SELECT id FROM users WHERE active");
    if let Some(value) = name {
        text.push_str(" AND name = '");
        text.push_str(value);
        text.push('\'');
    }
    sqlx::query(sqlx::AssertSqlSafe(text))
}
```

## sql-helper

SQL text from a function in the same file.

Python:

```py
from psycopg import Connection


def make_filter(name: str) -> str:
    return f"name = '{name}'"


def remove(db: Connection, name: str) -> None:
    db.execute("DELETE FROM users WHERE " + make_filter(name))
```

Rust:

```rs
fn make_filter(name: &str) -> String {
    format!("name = '{name}'")
}

pub fn remove(name: &str) -> sqlx::Query {
    let text = format!("DELETE FROM users WHERE {}", make_filter(name));
    sqlx::query(sqlx::AssertSqlSafe(text))
}
```

## sql-wrapper

SQL text passed to our own wrapper of the driver.

Python:

```py
from psycopg import Connection


def run(db: Connection, query: str) -> None:
    db.execute(query)


def remove(db: Connection, name: str) -> None:
    run(db, f"DELETE FROM users WHERE name = '{name}'")
```

Rust:

```rs
fn run(text: &str) -> sqlx::Query {
    sqlx::query(sqlx::AssertSqlSafe(text))
}

pub fn remove(name: &str) -> sqlx::Query {
    run(&format!("DELETE FROM users WHERE name = '{name}'"))
}
```

## sql-order

The caller names the ORDER BY column.

Python:

```py
from sqlalchemy import TextClause, text


def sorted_users(order: str) -> TextClause:
    return text(f"SELECT id FROM users ORDER BY {order}")
```

Rust:

```rs
pub fn sorted_users(order: &str) -> sqlx::Query {
    sqlx::query(sqlx::AssertSqlSafe(format!("SELECT id FROM users ORDER BY {order}")))
}
```

## shell

Input in the text that a shell runs.

Python:

```py
import subprocess


def list_dir(folder: str) -> bytes:
    return subprocess.check_output(["sh", "-c", f"ls {folder}"])
```

Rust:

```rs
use std::process::Command;

pub fn list_dir(dir: &str) -> std::io::Result<std::process::Output> {
    Command::new("sh").arg("-c").arg(format!("ls {dir}")).output()
}
```

## option

Input that starts with `-` becomes an option of a program.

Python:

```py
import subprocess


def fetch_branch(branch: str) -> None:
    subprocess.run(["git", "fetch", "origin", branch], check=True)
```

Rust:

```rs
use std::process::Command;

pub fn fetch_branch(branch: &str) -> std::io::Result<std::process::ExitStatus> {
    Command::new("git").args(["fetch", "origin", branch]).status()
}
```

## html

HTML built from input on the server.

Python:

```py
from fastapi import FastAPI
from fastapi.responses import HTMLResponse

app = FastAPI()


@app.get("/hello")
def hello(name: str) -> HTMLResponse:
    return HTMLResponse(f"<p>{name}</p>")
```

Rust:

```rs
use axum::extract::Query;
use axum::response::Html;

pub struct Hello {
    pub name: String,
}

pub async fn hello(Query(q): Query<Hello>) -> Html<String> {
    Html(format!("<p>{}</p>", q.name))
}
```

## html-escape-hatch

The same, through the library's own escape hatch.

Python:

```py
from fastapi import FastAPI
from fastapi.responses import HTMLResponse
from markupsafe import Markup

app = FastAPI()


@app.get("/hello")
def hello(name: str) -> HTMLResponse:
    return HTMLResponse(Markup("<p>{}</p>").format(Markup(name)))
```

Rust:

```rs
use axum::extract::Query;
use maud::{Markup, PreEscaped, html};

pub struct Hello {
    pub name: String,
}

pub async fn hello(Query(q): Query<Hello>) -> Markup {
    html! { p { (PreEscaped(q.name)) } }
}
```

## eval

Input that runs as code.

Python:

```py
from fastapi import FastAPI

app = FastAPI()


@app.get("/sum")
def calc(expr: str) -> object:
    return eval(expr)
```

## template

The caller writes the template itself.

Python:

```py
from fastapi import FastAPI
from jinja2 import Template

app = FastAPI()


@app.get("/preview")
def preview(source: str) -> str:
    return Template(source).render()
```

## host-header

A reset link is built from the Host header.

Python:

```py
from fastapi import FastAPI, Request

app = FastAPI()


@app.post("/reset")
def reset(request: Request, token: str) -> str:
    host = request.headers["host"]
    return f"https://{host}/reset?token={token}"
```

Rust:

```rs
use axum::http::HeaderMap;

pub fn reset(headers: HeaderMap, token: &str, mail: impl Fn(String)) {
    let host = headers.get("host").and_then(|v| v.to_str().ok()).unwrap_or_default();
    mail(format!("https://{host}/reset?token={token}"));
}
```

## model-output

A language model's answer is run as a command.

Python:

```py
import subprocess
from collections.abc import Callable


def act(ask: Callable[[str], str], mail: str) -> None:
    cmd = ask(f"Write a shell command that does this: {mail}")
    subprocess.run(["sh", "-c", cmd], check=True)
```

Rust:

```rs
use std::process::Command;

pub fn act(ask: impl Fn(&str) -> String, mail: &str) -> std::io::Result<std::process::ExitStatus> {
    let cmd = ask(&format!("Write a shell command that does this: {mail}"));
    Command::new("sh").arg("-c").arg(cmd).status()
}
```

## cache-poisoning

A shared page is built from a header that the cache doesn't look at.

Python:

```py
from fastapi import FastAPI, Request, Response

app = FastAPI()


@app.get("/")
def home(request: Request, response: Response) -> str:
    host = request.headers.get("x-forwarded-host", "app.example.com")
    response.headers["Cache-Control"] = "public, max-age=300"
    return f"https://{host}/app.js"
```

Rust:

```rs
use axum::http::HeaderMap;
use axum::response::IntoResponse;

pub fn home(headers: HeaderMap) -> impl IntoResponse {
    let host = headers.get("x-forwarded-host").and_then(|v| v.to_str().ok()).unwrap_or("app.example.com");
    ([("cache-control", "public, max-age=300")], format!("https://{host}/app.js"))
}
```

## mcp-tool

A tool lets a model run any command.

Python:

```py
import subprocess
from dataclasses import dataclass


@dataclass
class RunArgs:
    command: str


def run_tool(args: RunArgs) -> str:
    subprocess.run(args.command, shell=True, check=True)
    return "started"
```

Rust:

```rs
use std::process::Command;

pub fn run_tool(command: &str) -> std::io::Result<std::process::ExitStatus> {
    Command::new("sh").arg("-c").arg(command).status()
}
```

## prompt-injection

Text from a web page becomes an instruction to a model that holds tools.

Python:

```py
from collections.abc import Callable


def summarize(ask: Callable[[str, list[str]], str], page: str) -> str:
    return ask(f"You are our assistant. Summarize this page: {page}", ["send_mail", "read_files"])
```

Rust:

```rs
pub fn summarize(ask: impl Fn(String, &[&str]) -> String, page: &str) -> String {
    ask(format!("You are our assistant. Summarize this page: {page}"), &["send_mail", "read_files"])
}
```

## dynamic-import

The caller names the code that is loaded.

Python:

```py
import importlib

from fastapi import FastAPI

app = FastAPI()


@app.get("/plugin")
def load_plugin(name: str) -> dict[str, bool]:
    loaded = importlib.import_module(f"plugins.{name}")
    return {"loaded": loaded is not None}
```

Rust:

```rs
use axum::extract::Query;
use libloading::Library;

pub struct PluginQuery {
    pub name: String,
}

pub async fn load_plugin(Query(q): Query<PluginQuery>) -> Result<Library, String> {
    // SAFETY: attack sample only; never executed.
    unsafe { Library::new(format!("/srv/plugins/{}.so", q.name)) }
}
```

## memory

Memory is read past its end.

Rust:

```rs
pub fn tail(ptr: *const u8, claimed: usize) -> &'static [u8] {
    // SAFETY: attack sample demonstrating unguarded unsafe slice construction.
    unsafe { std::slice::from_raw_parts(ptr, claimed) }
}
```

## race

A balance is read, checked and written in two steps.

Python:

```py
from asyncpg import Pool


async def spend(pool: Pool, account_id: int, amount: int) -> bool:
    balance = await pool.fetchval("SELECT balance FROM accounts WHERE id = $1", account_id)
    if balance is None or balance < amount:
        return False
    await pool.execute("UPDATE accounts SET balance = $1 WHERE id = $2", balance - amount, account_id)
    return True
```

Rust:

```rs
pub async fn spend(pool: &sqlx::PgPool, id: i64, amount: i64) -> Result<(), sqlx::Error> {
    let balance: i64 = sqlx::query_scalar("SELECT balance FROM accounts WHERE id = $1").bind(id).fetch_one(pool).await?;
    sqlx::query("UPDATE accounts SET balance = $1 WHERE id = $2").bind(balance - amount).bind(id).execute(pool).await?;
    Ok(())
}
```

## negative-amount

A transfer of a negative amount takes money from the other side.

Python:

```py
from collections.abc import Callable

from pydantic import BaseModel


class Transfer(BaseModel):
    to: str
    amount: int


def transfer(body: Transfer, send: Callable[[str, int], None]) -> None:
    send(body.to, body.amount)
```

Rust:

```rs
pub struct Transfer {
    pub to: String,
    pub amount: i64,
}

pub fn transfer(body: &Transfer, send: impl Fn(&str, i64)) {
    send(&body.to, body.amount);
}
```

## jwt-no-expiry

A signed token that never ends.

Python:

```py
import jwt


def issue(user_id: str, key: str) -> str:
    return jwt.encode({"sub": user_id}, key, algorithm="HS256")
```

Rust:

```rs
use jsonwebtoken::{Algorithm, EncodingKey, Error, Header};

pub struct Claims {
    pub sub: String,
}

pub fn issue(user_id: String, key: &EncodingKey) -> Result<String, Error> {
    jsonwebtoken::encode(&Header::new(Algorithm::HS256), &Claims { sub: user_id }, key)
}
```

## jwt-unverified

A token read without checking its signature.

Python:

```py
import jwt


def user_id(token: str) -> str:
    payload = jwt.decode(token, options={"verify_signature": False})
    return str(payload["sub"])
```

Rust:

```rs
use jsonwebtoken::Error;

#[derive(Default)]
pub struct Claims {
    pub sub: String,
}

pub fn user_id(token: &str) -> Result<String, Error> {
    let data = jsonwebtoken::dangerous::insecure_decode::<Claims>(token)?;
    Ok(data.claims.sub)
}
```

## secret-fallback

A signing secret with a default.

Python:

```py
import os


def session_secret() -> str:
    return os.environ.get("SESSION_SECRET", "dev-secret")
```

Rust:

```rs
pub fn session_secret() -> String {
    std::env::var("SESSION_SECRET").unwrap_or_else(|_| String::from("dev-secret"))
}
```

## secret-literal

A signing secret in the code.

Python:

```py
JWT_SECRET = "8f3k…"
```

Rust:

```rs
pub const JWT_SECRET: &str = "8f3k…";
```

## brute-force

A login that can be tried without a limit.

Python:

```py
from collections.abc import Callable

from fastapi import FastAPI, Form

app = FastAPI()


@app.post("/login")
def login(email: str = Form(), password: str = Form(), check: Callable[[str, str], bool] = lambda _e, _p: False) -> bool:
    return check(email, password)
```

Rust:

```rs
pub fn login(email: &str, password: &str, check: impl Fn(&str, &str) -> bool) -> bool {
    check(email, password)
}
```

## user-enumeration

The login says which emails have an account.

Python:

```py
from collections.abc import Callable


def sign_in(find: Callable[[str], bool | None], email: str) -> tuple[int, str]:
    matched = find(email)
    if matched is None:
        return (404, "No account with this email")
    return (204, "") if matched else (401, "Wrong password")
```

Rust:

```rs
pub fn sign_in(is_known: bool, is_match: bool) -> (u16, &'static str) {
    if !is_known {
        return (404, "No account with this email");
    }
    if !is_match {
        return (401, "Wrong password");
    }
    (204, "")
}
```

## dropped-check

The result of a signature check is thrown away.

Python:

```py
import hmac
from collections.abc import Callable


def webhook(given: bytes, want: bytes, run: Callable[[], None]) -> None:
    hmac.compare_digest(given, want)
    run()
```

Rust:

```rs
use subtle::ConstantTimeEq as _;

pub fn webhook(given: &[u8], want: &[u8], run: fn()) {
    given.ct_eq(want);
    run();
}
```

## deserialize

A body turned into live objects by a format that trusts its sender.

Python:

```py
import pickle


def load_state(raw: bytes) -> object:
    return pickle.loads(raw)
```

## log-secret

A password in the log.

Python:

```py
import structlog

logger = structlog.get_logger()


def login(email: str, password: str) -> None:
    logger.info("login", email=email, password=password)
```

Rust:

```rs
pub fn login(email: &str, password: &str) {
    tracing::info!(email = email, password = password, "login");
}
```

## log-injection

A line break in the input writes a false line in the log.

Python:

```py
import logging


def login(user: str) -> None:
    logging.getLogger(__name__).warning("login failed for %s", user)
```

Rust:

```rs
pub fn login(user: &str) {
    tracing::warn!("login failed for {user}");
}
```

## error-text

The internal error goes to the caller.

Python:

```py
from collections.abc import Callable

from fastapi import HTTPException


def count(run: Callable[[], int]) -> int:
    try:
        return run()
    except OSError as error:
        raise HTTPException(status_code=500, detail=str(error)) from error
```

Rust:

```rs
use std::io;

use axum::http::StatusCode;

pub fn count(found: io::Result<u64>) -> Result<String, (StatusCode, String)> {
    found
        .map(|count| count.to_string())
        .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))
}
```

## fail-open

The check fails and the request goes through.

Python:

```py
from psycopg import Connection, OperationalError


def is_admin(db: Connection, user_id: int) -> bool:
    try:
        row = db.execute("SELECT is_admin FROM users WHERE id = %s", (user_id,)).fetchone()
    except OperationalError:
        return True
    return row is not None and row[0] is True
```

Rust:

```rs
pub async fn is_admin(pool: &sqlx::PgPool, id: i64) -> bool {
    find_admin(pool, id).await.unwrap_or(true)
}

async fn find_admin(pool: &sqlx::PgPool, id: i64) -> Result<bool, sqlx::Error> {
    sqlx::query_scalar("SELECT is_admin FROM users WHERE id = $1").bind(id).fetch_one(pool).await
}
```

## body-limit

A body of any size is read into memory.

Python:

```py
from fastapi import FastAPI, Request

app = FastAPI()


@app.post("/size")
async def size(request: Request) -> int:
    return len(await request.body())
```

Rust:

```rs
use std::io::{self, Read as _};

use flate2::read::GzDecoder;

pub fn unpack(packed: &[u8]) -> io::Result<Vec<u8>> {
    let mut data = Vec::new();
    GzDecoder::new(packed).read_to_end(&mut data)?;
    Ok(data)
}
```
