# An answer holds no secret

A password, or the hash of one, goes back to nobody: whoever can read the answer can try guesses against it. A new token goes to its owner once, in a field with a name. A token that is the whole answer is most often a line left over from a test.

Checked by `no-sensitive-output` (TypeScript), `secretanswer` (Go), `secret-answer` (Python), `secret-type` (Blood) and `secret-answer` (Rust).

## Bad: a token as the whole answer

```ts
import { Hono } from "hono";

export const routes = (accessToken: string, apiKey: string) =>
  new Hono()
    .get("/token", (c) => c.text(accessToken)) // bad
    .get("/key", (c) => c.body(apiKey)); // bad
```

```go
package server

import (
	"fmt"
	"io"
	"net/http"
)

func token(w http.ResponseWriter, accessToken string) {
	fmt.Fprint(w, accessToken) // bad
}

func key(w http.ResponseWriter, apiKey string) {
	io.WriteString(w, apiKey) // bad
	w.Write([]byte(apiKey))   // bad
}
```

```blood
namespace app

pub fn token(access_token: std.Redacted<str>) -> http.Response { http.Response.ok("${access_token.expose()}") } // bad

pub fn key(api_key: std.Redacted<str>) -> http.Response {
    http.Response.text(200, api_key.expose().to_owned()) // bad
}
```

```py
from fastapi.responses import PlainTextResponse, Response


def token(access_token: str) -> PlainTextResponse:
    return PlainTextResponse(access_token)  # bad


def key(api_key: str) -> Response:
    return Response(api_key)  # bad
```

```rs
use http::Response;

pub fn token(access_token: String) -> Response<String> {
    Response::new(access_token) // bad
}

pub fn key(api_key: String) -> Response<String> {
    Response::new(api_key) // bad
}
```

## Bad: a password in the JSON

> **Blood differs:** `secret-type` lets a struct with `@derive(std.Json)` hold a password as text, because the body of a request has to, and doesn't ask whether an answer sends one.

```ts
import { Hono } from "hono";

type User = { readonly id: string; readonly password: string; readonly passwordHash: string };

export const routes = (user: User) =>
  new Hono()
    .get("/me", (c) => c.json({ id: user.id, password: user.password })) // bad
    .get("/admin", (c) => c.json({ id: user.id, password_hash: user.passwordHash })); // bad
```

```go
package server

import (
	"encoding/json/v2"
	"net/http"
)

type User struct {
	ID       string `json:"id"`
	Password string `json:"password"`
}

type Row struct {
	ID           string `json:"id"`
	PasswordHash string `json:"password_hash"`
}

func me(w http.ResponseWriter, user User) error {
	return json.MarshalWrite(w, user) // bad
}

func admin(w http.ResponseWriter, row Row) error {
	return json.MarshalWrite(w, row) // bad
}
```

```blood
namespace app

@derive(std.Json)
pub struct User {
    pub id: str,
    pub password: str,
}

@derive(std.Json)
pub struct Row {
    pub id: str,
    pub password_hash: str,
}

pub fn me(user: User) -> http.Response { http.Response.json(200, user) } // bad

pub fn admin(row: Row) -> http.Response { http.Response.json(200, row) } // bad
```

```py
from dataclasses import dataclass

from fastapi.responses import JSONResponse


@dataclass
class User:
    id: str
    password: str
    password_hash: str


def me(user: User) -> JSONResponse:
    return JSONResponse({"id": user.id, "password": user.password})  # bad


def admin(user: User) -> JSONResponse:
    return JSONResponse({"id": user.id, "password_hash": user.password_hash})  # bad
```

```rs
use axum::Json;
use serde_json::{Value, json};

pub struct User {
    pub id: String,
    pub password: String,
    pub password_hash: String,
}

pub fn me(user: &User) -> Json<Value> {
    Json(json!({ "id": user.id, "password": user.password })) // bad
}

pub fn admin(user: &User) -> Json<Value> {
    Json(json!({ "id": user.id, "password_hash": user.password_hash })) // bad
}
```

## Bad: a password under a key

```ts
import { Hono } from "hono";

export const routes = (password: string, hash: string) =>
  new Hono()
    .get("/me", (c) => c.json({ password })) // bad
    .get("/admin", (c) => c.json({ password_hash: hash })); // bad
```

```go
package server

import (
	"encoding/json/v2"
	"net/http"
)

func me(w http.ResponseWriter, password string) error {
	return json.MarshalWrite(w, map[string]string{"password": password}) // bad
}

func admin(w http.ResponseWriter, hash string) error {
	return json.MarshalWrite(w, map[string]string{"password_hash": hash}) // bad
}
```

```blood
namespace app

pub fn me(password: std.Redacted<str>) -> http.Response {
    http.Response.ok("{\"password\":\"${password.expose()}\"}") // bad
}
```

```py
from fastapi.responses import JSONResponse


def me(password: str) -> JSONResponse:
    return JSONResponse({"password": password})  # bad


def admin(hashed: str) -> JSONResponse:
    return JSONResponse({"password_hash": hashed})  # bad
```

```rs
use axum::Json;
use serde_json::{Value, json};

pub fn me(password: &str) -> Json<Value> {
    Json(json!({ "password": password })) // bad
}

pub fn admin(hashed: &str) -> Json<Value> {
    Json(json!({ "password_hash": hashed })) // bad
}
```

## Good: the fields that the reader needs

```ts
import { Hono } from "hono";

type User = { readonly id: string; readonly name: string; readonly password: string };

export const routes = (user: User) => new Hono().get("/me", (c) => c.json({ id: user.id, name: user.name }));
```

```go
package server

import (
	"encoding/json/v2"
	"net/http"
)

type User struct {
	ID       string `json:"id"`
	Name     string `json:"name"`
	Password string `json:"-"`
}

func me(w http.ResponseWriter, user User) error {
	return json.MarshalWrite(w, user)
}
```

```blood
namespace app

@derive(std.Json)
pub struct User {
    pub id: str,
    pub name: str,
}

pub fn me(user: User) -> http.Response { http.Response.json(200, user) }
```

```py
from dataclasses import dataclass

from fastapi.responses import JSONResponse


@dataclass
class User:
    id: str
    name: str
    password: str


def me(user: User) -> JSONResponse:
    return JSONResponse({"id": user.id, "name": user.name})
```

```rs
use axum::Json;
use serde_json::{Value, json};

pub struct User {
    pub id: String,
    pub name: String,
}

pub fn me(user: &User) -> Json<Value> {
    Json(json!({ "id": user.id, "name": user.name }))
}
```

## Look-alike: a new token for its owner

```ts
import { Hono } from "hono";

export const routes = (accessToken: string) =>
  new Hono().post("/token", (c) => c.json({ access_token: accessToken, token_type: "Bearer" }));
```

```go
package server

import (
	"encoding/json/v2"
	"net/http"
)

type Grant struct {
	AccessToken string `json:"access_token"`
	TokenType   string `json:"token_type"`
}

func grant(w http.ResponseWriter, accessToken string) error {
	return json.MarshalWrite(w, Grant{AccessToken: accessToken, TokenType: "Bearer"})
}
```

```blood
namespace app

pub fn grant(access_token: std.Redacted<str>) -> http.Response {
    http.Response.ok("{\"access_token\":\"${access_token.expose()}\",\"token_type\":\"Bearer\"}")
}
```

```py
from fastapi.responses import JSONResponse


def grant(access_token: str) -> JSONResponse:
    return JSONResponse({"access_token": access_token, "token_type": "Bearer"})
```

```rs
use axum::Json;
use serde_json::{Value, json};

pub fn grant(access_token: &str) -> Json<Value> {
    Json(json!({ "access_token": access_token, "token_type": "Bearer" }))
}
```

## Look-alike: a CSRF token, which the page has to read

```ts
import { Hono } from "hono";

export const routes = (csrfToken: string) => new Hono().get("/csrf", (c) => c.text(csrfToken));
```

```go
package server

import (
	"io"
	"net/http"
)

func csrf(w http.ResponseWriter, csrfToken string) {
	io.WriteString(w, csrfToken)
}
```

```blood
namespace app

pub fn csrf(csrf_token: std.Redacted<str>) -> http.Response { http.Response.ok("${csrf_token.expose()}") }
```

```py
from fastapi.responses import PlainTextResponse


def csrf(csrf_token: str) -> PlainTextResponse:
    return PlainTextResponse(csrf_token)
```

```rs
use http::Response;

pub fn csrf(csrf_token: String) -> Response<String> {
    Response::new(csrf_token)
}
```
