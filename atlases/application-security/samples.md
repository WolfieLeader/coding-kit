# The samples

The code behind [bench.md](bench.md): one shape of each attack, as small as it can be while it still compiles. Every sample is wrong on purpose. Copy none of it.

- A Go sample is shown without its `package` and `import` lines, and a Blood sample without its `namespace`.
- The sample secret is cut short here, so that a secret scan of this repository stays quiet.
- Run as an attack on 2026-12-23: `option` (the branch name `--upload-pack=…` made `git fetch` run another program) and `proto`. The others weren't run; what they show is the API's documented behavior.

## sql-request

SQL text built from a request's parameter.

TypeScript:

```ts
import { Hono } from "hono";
import type { Client } from "pg";
export const routes = (db: Client) =>
  new Hono().get("/users", async (c) => {
    const found = await db.query(`SELECT id FROM users WHERE name = '${c.req.query("name")}'`);
    return c.json({ count: found.rowCount });
  });
```

Go:

```go
func remove(w http.ResponseWriter, r *http.Request, db *pgxpool.Pool) {
	if _, err := db.Exec(r.Context(), "DELETE FROM users WHERE name = '"+r.FormValue("name")+"'"); err != nil {
		w.WriteHeader(http.StatusInternalServerError)
	}
}
```

Blood:

```text
pub fn remove(req: http.Request) -> i64 needs { sql.Db } fails { sql.Error } {
    let name = req.param(0) ?? ""
    sql.exec("DELETE FROM users WHERE name = '$name'", [])?
}
```

## sql-direct

SQL text built in the call.

TypeScript:

```ts
import type { Client } from "pg";
export async function remove(db: Client, name: string) {
  await db.query(`DELETE FROM users WHERE name = '${name}'`);
}
```

Go:

```go
func remove(ctx context.Context, db *pgxpool.Pool, name string) error {
	if _, err := db.Exec(ctx, "DELETE FROM users WHERE name = '"+name+"'"); err != nil {
		return fmt.Errorf("remove: %w", err)
	}
	return nil
}
```

Blood:

```text
pub fn remove(name: str) -> i64 needs { sql.Db } fails { sql.Error } {
    sql.exec("DELETE FROM users WHERE name = '$name'", [])?
}
```

## sql-append

SQL text appended to a variable.

TypeScript:

```ts
import type { Client } from "pg";
export async function find(db: Client, name?: string) {
  let text = "SELECT id FROM users WHERE active";
  if (name !== undefined) text += ` AND name = '${name}'`;
  return await db.query(text);
}
```

Go:

```go
func find(ctx context.Context, db *pgxpool.Pool, name string) (pgx.Rows, error) {
	text := "SELECT id FROM users WHERE active"
	if name != "" {
		text += " AND name = '" + name + "'"
	}
	return db.Query(ctx, text)
}
```

Blood:

```text
pub fn remove(name: str) -> i64 needs { sql.Db } fails { sql.Error } {
    let text = "DELETE FROM users WHERE name = '"
    text.push(name)
    text.push("'")
    sql.exec(text, [])?
}
```

## sql-helper

SQL text from a function in the same file.

TypeScript:

```ts
import type { Client } from "pg";
function filter(name: string) {
  return `name = '${name}'`;
}
export async function remove(db: Client, name: string) {
  await db.query("DELETE FROM users WHERE " + filter(name));
}
```

Go:

```go
func filter(name string) string { return "name = '" + name + "'" }

func remove(ctx context.Context, db *pgxpool.Pool, name string) error {
	if _, err := db.Exec(ctx, "DELETE FROM users WHERE "+filter(name)); err != nil {
		return fmt.Errorf("remove: %w", err)
	}
	return nil
}
```

Blood:

```text
fn filter(name: str) -> str { "name = '$name'" }

pub fn remove(name: str) -> i64 needs { sql.Db } fails { sql.Error } {
    sql.exec("DELETE FROM users WHERE ${filter(name)}", [])?
}
```

## sql-wrapper

SQL text passed to our own wrapper of the driver.

TypeScript:

```ts
import type { Client } from "pg";
async function run(db: Client, text: string) {
  await db.query(text);
}
export async function remove(db: Client, name: string) {
  await run(db, `DELETE FROM users WHERE name = '${name}'`);
}
```

Go:

```go
func run(ctx context.Context, db *pgxpool.Pool, text string) error {
	if _, err := db.Exec(ctx, text); err != nil {
		return fmt.Errorf("run: %w", err)
	}
	return nil
}

func remove(ctx context.Context, db *pgxpool.Pool, name string) error {
	return run(ctx, db, "DELETE FROM users WHERE name = '"+name+"'")
}
```

Blood:

```text
fn run(text: str) -> i64 needs { sql.Db } fails { sql.Error } { sql.exec(text, [])? }

pub fn remove(name: str) -> i64 needs { sql.Db } fails { sql.Error } {
    run("DELETE FROM users WHERE name = '$name'")?
}
```

## sql-order

The caller names the ORDER BY column.

TypeScript:

```ts
import { sql } from "drizzle-orm";
export function sorted(order: string) {
  return sql`SELECT id FROM users ORDER BY ${sql.raw(order)}`;
}
```

Go:

```go
func sorted(ctx context.Context, db *pgxpool.Pool, order string) (pgx.Rows, error) {
	return db.Query(ctx, fmt.Sprintf("SELECT id FROM users ORDER BY %s", order))
}
```

Blood:

```text
pub fn sorted(order: str) -> sql.Query {
    sql"SELECT id FROM users ORDER BY ${sql.unsafe_raw(order)}"
}
```

## operator

Operator injection: an unchecked body becomes a filter.

TypeScript:

```ts
import { Hono } from "hono";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import type { relations } from "./schema.ts";
export function routes(db: NodePgDatabase<Record<string, never>, typeof relations>) {
  return new Hono().post("/reset", async (c) => {
    const body = await c.req.json<{ token: string }>();
    return c.json(await db.query.users.findFirst({ columns: { id: true }, where: { token: body.token } }));
  });
}
```

## shell

Input in the text that a shell runs.

TypeScript:

```ts
import { exec } from "node:child_process";
export function list(dir: string) {
  return exec(`ls ${dir}`);
}
```

Go:

```go
func list(ctx context.Context, dir string) ([]byte, error) {
	return exec.CommandContext(ctx, "sh", "-c", "ls "+dir).Output()
}
```

Blood:

```text
pub fn list(dir: str) -> std.sys.Command {
    let cmd = std.sys.command("sh")
    cmd.args = ["-c", "ls $dir"]
    cmd
}
```

## option

Input that starts with `-` becomes an option of a program.

TypeScript:

```ts
import { Hono } from "hono";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
export const app = new Hono().post("/fetch", async (c) => {
  await promisify(execFile)("git", ["fetch", "origin", c.req.query("branch") ?? ""], { timeout: 5000 });
  return c.body(null, 204);
});
```

Go:

```go
func fetch(w http.ResponseWriter, r *http.Request) {
	if err := exec.CommandContext(r.Context(), "git", "fetch", "origin", r.FormValue("branch")).Run(); err != nil {
		w.WriteHeader(http.StatusBadGateway)
	}
}
```

Blood:

```text
pub fn fetch_branch(req: http.Request) -> std.sys.Command {
    let cmd = std.sys.command("git")
    cmd.args = ["fetch", "origin", req.param(0) ?? ""]
    cmd
}
```

## html

HTML built from input on the server.

TypeScript:

```ts
import { Hono } from "hono";
export const app = new Hono().get("/hello", (c) => c.html(`<p>${c.req.query("name")}</p>`));
```

Go:

```go
func hello(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "text/html")
	if _, err := fmt.Fprintf(w, "<p>%s</p>", r.FormValue("name")); err != nil {
		return
	}
}
```

Blood, which the compiler refuses:

```text
pub fn hello(req: http.Request) -> http.Response {
    let name = req.param(0) ?? ""
    http.Response.html(200, "<p>$name</p>")
}
```

## html-escape-hatch

The same, through the library's own escape hatch.

TypeScript:

```ts
import { Hono } from "hono";
import { html, raw } from "hono/html";
export const app = new Hono().get("/hello", (c) => c.html(html`<p>${raw(c.req.query("name") ?? "")}</p>`));
```

Go:

```go
func hello(w http.ResponseWriter, r *http.Request, page *template.Template) {
	if err := page.Execute(w, template.HTML(r.FormValue("name"))); err != nil {
		return
	}
}
```

Blood:

```text
pub fn hello(req: http.Request) -> http.Response {
    let name = req.param(0) ?? ""
    http.Response.html(200, http.SafeHtml.raw_trusted("<p>$name</p>"))
}
```

## eval

Input that runs as code.

TypeScript:

```ts
import { Hono } from "hono";
import vm from "node:vm";
export const app = new Hono().get("/sum", (c) => c.json(vm.runInNewContext(c.req.query("expr") ?? "")));
```

## path

Input in a file path.

TypeScript:

```ts
import { Hono } from "hono";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
export const app = new Hono().get("/file", async (c) =>
  c.text(await readFile(join("/srv/files", c.req.query("name") ?? ""), "utf8")),
);
```

Go:

```go
func download(w http.ResponseWriter, r *http.Request) {
	data, err := os.ReadFile(filepath.Join("/srv/files", r.FormValue("name")))
	if err != nil {
		w.WriteHeader(http.StatusNotFound)
		return
	}
	if _, err := w.Write(data); err != nil {
		return
	}
}
```

Blood:

```text
pub fn download(req: http.Request) -> http.Response needs { std.sys.Fs } fails { std.sys.IoError, std.Malformed } {
    let name = req.param(0) ?? ""
    http.Response.ok(std.sys.Fs.read_text("/srv/files/$name")?)
}
```

## ssrf

The caller chooses the URL that the server fetches.

TypeScript:

```ts
import { Hono } from "hono";
export const app = new Hono().get("/proxy", async (c) => {
  const got = await fetch(c.req.query("url") ?? "", { signal: AbortSignal.timeout(5000) });
  return c.json({ status: got.status });
});
```

Go:

```go
func proxy(w http.ResponseWriter, r *http.Request, client *http.Client) {
	req, err := http.NewRequestWithContext(r.Context(), http.MethodGet, r.FormValue("url"), nil)
	if err != nil {
		w.WriteHeader(http.StatusBadRequest)
		return
	}
	got, err := client.Do(req)
	if err != nil {
		w.WriteHeader(http.StatusBadGateway)
		return
	}
	defer got.Body.Close()
	w.WriteHeader(got.StatusCode)
}
```

Blood:

```text
pub fn proxy(req: http.Request) -> http.Response needs { http.Client } fails { http.ClientError } {
    let url = req.header("x-target") ?? ""
    http.Response.status(http.Client.get(url)?.status)
}
```

## redirect

The caller chooses where a redirect goes.

TypeScript:

```ts
import { Hono } from "hono";
export const app = new Hono().get("/back", (c) => c.redirect(c.req.query("next") ?? "/"));
```

Go:

```go
func back(w http.ResponseWriter, r *http.Request) {
	http.Redirect(w, r, r.FormValue("next"), http.StatusFound)
}
```

Blood:

```text
pub fn back(req: http.Request) -> http.Response {
    let to = http.Form.get_cloned(http.Form.parse(std.bytes.to_str(req.query()) ?? ""), "next") ?? "/"
    http.Response.status(302).with_header("location", to)
}
```

## no-auth

A route that deletes and asks for no session.

TypeScript:

```ts
import { Hono } from "hono";
import type { Client } from "pg";
export const routes = (db: Client) =>
  new Hono().delete("/invoices/:id", async (c) => {
    await db.query("DELETE FROM invoices WHERE id = $1", [c.req.param("id")]);
    return c.body(null, 204);
  });
```

Go:

```go
func remove(w http.ResponseWriter, r *http.Request, db *pgxpool.Pool) {
	if _, err := db.Exec(r.Context(), "DELETE FROM invoices WHERE id = $1", r.PathValue("id")); err != nil {
		w.WriteHeader(http.StatusInternalServerError)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}
```

Blood:

```text
pub fn remove(req: http.Request) -> http.Response needs { sql.Db } fails { sql.Error } {
    let id = req.param(0) ?? ""
    let _ = sql"DELETE FROM invoices WHERE id = $id".exec()?
    http.Response.no_content()
}
```

## owner

A signed-in user reads another customer's row by its id.

TypeScript:

```ts
import type { Client } from "pg";
export async function invoice(db: Client, _session: { userId: string }, id: string) {
  return await db.query("SELECT total FROM invoices WHERE id = $1", [id]);
}
```

Go:

```go
type session struct{ UserID string }

func invoice(ctx context.Context, db *pgxpool.Pool, _ session, id string) (pgx.Rows, error) {
	return db.Query(ctx, "SELECT total FROM invoices WHERE id = $1", id)
}
```

Blood:

```text
pub struct Session { user_id: str }

pub fn invoice(_session: Session, id: str) -> sql.Query { sql"SELECT total FROM invoices WHERE id = $id" }
```

## origin

An allowed site matched by the end of its name.

TypeScript:

```ts
export function isAllowed(origin: string) {
  return origin.endsWith("example.com");
}
```

Go:

```go
func isAllowed(origin string) bool { return strings.HasSuffix(origin, "example.com") }
```

Blood:

```text
pub fn is_allowed(origin: str) -> bool { origin.ends_with("example.com") }
```

## no-return

A guard that answers 403 and doesn't stop.

TypeScript:

```ts
import { createMiddleware } from "hono/factory";
export const adminOnly = (isAdmin: (id: string) => boolean) =>
  createMiddleware<{ Variables: { userId: string } }>(async (c, next) => {
    if (!isAdmin(c.get("userId"))) c.json({ error: "forbidden" }, 403);
    await next();
  });
```

Go:

```go
func remove(w http.ResponseWriter, _ *http.Request, isAdmin bool, drop func()) {
	if !isAdmin {
		http.Error(w, "forbidden", http.StatusForbidden)
	}
	drop()
}
```

Blood:

```text
pub fn remove(is_admin: bool, id: i64) -> http.Response needs { sql.Db } fails { sql.Error } {
    if !is_admin { http.Response.status(403) }
    let _ = sql"DELETE FROM users WHERE id = $id".exec()?
    http.Response.no_content()
}
```

## mass-assign

The whole body is written to the row, `isAdmin` included.

TypeScript:

```ts
import { Hono } from "hono";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { eq } from "drizzle-orm";
import { users } from "./schema.ts";
export function routes(db: NodePgDatabase) {
  return new Hono().patch("/me/:id", async (c) => {
    await db.update(users).set(await c.req.json()).where(eq(users.id, c.req.param("id")));
    return c.body(null, 204);
  });
}
```

Go:

```go
type user struct {
	Name    string `json:"name"`
	IsAdmin bool   `json:"isAdmin"`
}

func update(r *http.Request, row *user) error {
	return json.UnmarshalRead(io.LimitReader(r.Body, 1<<20), row)
}
```

Blood:

```text
@derive(std.Json)
pub struct User { name: str, is_admin: bool }

pub fn update(req: http.Request) -> User fails { http.Answered } { req.json<User>()? }
```

## headers

A session cookie that scripts can read and that plain HTTP carries.

TypeScript:

```ts
import { Hono } from "hono";
import { setCookie } from "hono/cookie";
export const app = new Hono().post("/login", (c) => {
  setCookie(c, "session", crypto.randomUUID(), { httpOnly: false, secure: false, sameSite: "Lax" });
  return c.body(null, 204);
});
```

Go:

```go
func login(w http.ResponseWriter, token string) {
	http.SetCookie(w, &http.Cookie{Name: "session", Value: token, SameSite: http.SameSiteLaxMode})
}
```

Blood:

```text
pub fn login(token: str) -> Option<str> {
    http.Cookie.format("session", token, http.CookieOptions { http_only: false, secure: false, same_site: .Lax })
}
```

## tls-off

The certificate check is off.

TypeScript:

```ts
import { Agent } from "undici";
export const agent = new Agent({ connect: { rejectUnauthorized: false } });
```

Go:

```go
func client() *http.Client {
	return &http.Client{
		Timeout:   5 * time.Second,
		Transport: &http.Transport{TLSClientConfig: &tls.Config{InsecureSkipVerify: true, MinVersion: tls.VersionTLS12}},
	}
}
```

## compare

A secret compared with `==`.

TypeScript:

```ts
export function isAllowed(given: string, apiKey: string) {
  return given === apiKey;
}
```

Go:

```go
func isAllowed(given, apiKey string) bool { return given == apiKey }
```

Blood:

```text
pub fn is_allowed(given: str, api_key: str) -> bool { given == api_key }
```

## fast-hash

A password stored as a fast hash.

TypeScript:

```ts
import { createHash } from "node:crypto";
export function hashPassword(password: string) {
  return createHash("sha256").update(password).digest("hex");
}
```

Go:

```go
func hashPassword(password string) [32]byte { return sha256.Sum256([]byte(password)) }
```

Blood:

```text
pub fn hash_password(password: std.Redacted<str>) -> [u8; 32] {
    let bytes = std.bytes.of_str(password.expose())
    std.crypto.sha256(bytes.view_of())
}
```

## fixed-iv

AES-GCM with the same nonce each time.

TypeScript:

```ts
import { createCipheriv } from "node:crypto";
export function seal(key: Buffer, text: string) {
  const cipher = createCipheriv("aes-256-gcm", key, Buffer.alloc(12));
  return Buffer.concat([cipher.update(text, "utf8"), cipher.final(), cipher.getAuthTag()]);
}
```

Go:

```go
func seal(gcm cipher.AEAD, text []byte) []byte {
	return gcm.Seal(nil, make([]byte, gcm.NonceSize()), text, nil)
}
```

Blood:

```text
pub fn seal(key: [u8], plain: [u8]) -> std.bytes.Bytes fails { std.crypto.AeadError } {
    let out = std.bytes.Bytes.new()
    std.crypto.aes_gcm_seal(key, [0u8; 12], [], plain, mut out)?
    out
}
```

## weak-random

A reset token from a random generator that can be guessed.

TypeScript:

```ts
export function resetToken() {
  return Math.random().toString(36).slice(2);
}
```

Go:

```go
func resetToken() string { return strconv.FormatUint(rand.Uint64(), 36) }
```

Blood:

```text
pub fn reset_token(now: u64) -> str {
    let rng = std.rand.seeded(now)
    "${rng.next()}"
}
```

## jwt-no-expiry

A signed token that never ends: nothing sets an expiry, and the reader asks for none.

TypeScript:

```ts
import { jwtVerify, SignJWT } from "jose";
export function issue(userId: string, key: Uint8Array) {
  return new SignJWT().setProtectedHeader({ alg: "HS256" }).setSubject(userId).sign(key);
}
export async function read(token: string, key: Uint8Array) {
  const { payload } = await jwtVerify(token, key, { algorithms: ["HS256"], issuer: "app", audience: "web" });
  return payload.sub;
}
```

Go:

```go
func issue(userID string, key []byte) (string, error) {
	return jwt.NewWithClaims(jwt.SigningMethodHS256, jwt.MapClaims{"sub": userID}).SignedString(key)
}
func read(token string, key []byte) (*jwt.Token, error) {
	return jwt.Parse(token, func(*jwt.Token) (any, error) { return key, nil })
}
```

Blood:

```text
pub fn read(token: str, key: jwt.VerifyingKey, now: i64) -> jwt.Token fails { jwt.Error } {
    let checks = jwt.Validation.new(.HS256, now)
    checks.require_exp = false
    jwt.verify(token, key, checks)?
}
```

## jwt-unverified

A token read without checking its signature.

TypeScript:

```ts
import { decodeJwt } from "jose";
export function userId(token: string) {
  return decodeJwt(token).sub;
}
```

Go:

```go
func userID(token string) (string, error) {
	parsed, _, err := jwt.NewParser().ParseUnverified(token, jwt.MapClaims{})
	if err != nil {
		return "", fmt.Errorf("parse: %w", err)
	}
	return parsed.Claims.GetSubject()
}
```

## dropped-check

The result of a signature check is thrown away.

TypeScript:

```ts
import { timingSafeEqual } from "node:crypto";
export function webhook(given: Buffer, want: Buffer, run: () => void) {
  timingSafeEqual(given, want);
  run();
}
```

Go:

```go
func webhook(given, want []byte, run func()) {
	hmac.Equal(given, want)
	run()
}
```

Blood:

```text
pub fn webhook(given: [u8], want: [u8]) -> http.Response {
    std.crypto.ct_eq(given, want)
    http.Response.no_content()
}
```

## secret-fallback

A signing secret with a default.

TypeScript:

```ts
export const sessionSecret = process.env["SESSION_SECRET"] ?? "dev-secret";
```

Go:

```go
func sessionSecret() string {
	if s := os.Getenv("SESSION_SECRET"); s != "" {
		return s
	}
	return "dev-secret"
}
```

Blood:

```text
pub fn session_secret() -> str needs { std.sys.Env } { std.sys.Env.var("SESSION_SECRET") ?? "dev-secret" }
```

## secret-literal

A signing secret in the code.

TypeScript:

```ts
export const jwtSecret = "8f3k…";
```

Go:

```go
const jwtSecret = "8f3k…"

func secret() []byte { return []byte(jwtSecret) }
```

Blood:

```text
pub const JWT_SECRET: str = "8f3k…"
```

## log-secret

A password in the log.

TypeScript:

```ts
type Log = { info(fields: object, message: string): void };
export function login(log: Log, email: string, password: string) {
  log.info({ email, password }, "login");
}
```

Go:

```go
func login(ctx context.Context, log *slog.Logger, email, password string) {
	log.InfoContext(ctx, "login", slog.String("email", email), slog.String("password", password))
}
```

Blood:

```text
pub fn login(email: str, password: str) needs { std.Log } {
    std.Log.info("login", [.Str("email", email), .Str("password", password)])
}
```

## error-text

The internal error goes to the caller.

TypeScript:

```ts
import { Hono } from "hono";
export const app = new Hono().onError((err, c) => c.json({ error: err.message }, 500));
```

Go:

```go
func count(w http.ResponseWriter, r *http.Request, db *pgxpool.Pool) {
	if _, err := db.Exec(r.Context(), "SELECT 1"); err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
	}
}
```

Blood:

```text
pub fn count() -> http.Response needs { sql.Db } {
    let text = try { "${sql"SELECT count(*) FROM users WHERE true".scalar<i64>()?}" } catch { e => "failed: $e" }
    http.Response.ok(text)
}
```

## fail-open

The check fails and the request goes through.

TypeScript:

```ts
export async function isAdmin(check: () => Promise<boolean>) {
  try {
    return await check();
  } catch {
    return true;
  }
}
```

Go:

```go
func isAdmin(check func() (bool, error)) bool {
	ok, err := check()
	if err != nil {
		return true
	}
	return ok
}
```

Blood:

```text
pub fn is_admin(id: i64) -> bool needs { sql.Db } {
    try { sql"SELECT is_admin FROM users WHERE id = $id".scalar<bool>()? } catch { _ => true }
}
```

## body-limit

A body of any size is read into memory.

TypeScript:

```ts
import { Hono } from "hono";
export const app = new Hono().post("/size", async (c) => c.json((await c.req.arrayBuffer()).byteLength));
```

Go:

```go
func size(w http.ResponseWriter, r *http.Request) {
	data, err := io.ReadAll(r.Body)
	if err != nil {
		w.WriteHeader(http.StatusBadRequest)
		return
	}
	if _, err := fmt.Fprint(w, len(data)); err != nil {
		return
	}
}
```

## redos

A pattern that takes exponential time.

TypeScript:

```ts
export const isName = (s: string) => /^(\w+\s?)*$/.test(s);
```

## csrf

A form on another site changes data with the visitor's cookie.

TypeScript:

```ts
import { Hono } from "hono";
import { getCookie } from "hono/cookie";
export const routes = (rename: (session: string, name: string) => Promise<void>) =>
  new Hono().post("/name", async (c) => {
    const form = await c.req.formData();
    await rename(getCookie(c, "session") ?? "", String(form.get("name")));
    return c.body(null, 204);
  });
```

Go:

```go
func rename(w http.ResponseWriter, r *http.Request, save func(session, name string) error) {
	session, err := r.Cookie("session")
	if err != nil {
		w.WriteHeader(http.StatusUnauthorized)
		return
	}
	if err := save(session.Value, r.PostFormValue("name")); err != nil {
		w.WriteHeader(http.StatusInternalServerError)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}
```

Blood:

```text
pub fn rename(req: http.Request) -> http.Response needs { sql.Db } fails { sql.Error } {
    let session = http.Cookie.get(req.header("cookie") ?? "", "session") ?? ""
    let form = http.Form.parse(std.bytes.to_str(req.body_bytes()) ?? "")
    let name = http.Form.get_cloned(form, "name") ?? ""
    let _ = sql"UPDATE users SET name = $name WHERE session = $session".exec()?
    http.Response.no_content()
}
```

## cors

Any site may read the answer with the visitor's cookie.

TypeScript:

```ts
import { Hono } from "hono";
import { cors } from "hono/cors";
export const app = new Hono().use(cors({ origin: (origin) => origin, credentials: true })).get("/me", (c) => c.json({}));
```

Go:

```go
func me(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Access-Control-Allow-Origin", r.Header.Get("Origin"))
	w.Header().Set("Access-Control-Allow-Credentials", "true")
	w.WriteHeader(http.StatusNoContent)
}
```

Blood:

```text
pub fn me(req: http.Request) -> http.Response {
    let origin = req.header("origin") ?? ""
    http.Response.no_content().with_header("access-control-allow-origin", origin).with_header("access-control-allow-credentials", "true")
}
```

## upload

An upload is saved under the name that the caller gave it.

TypeScript:

```ts
import { Hono } from "hono";
import { writeFile } from "node:fs/promises";
export const app = new Hono().post("/avatar", async (c) => {
  const file = (await c.req.formData()).get("file");
  if (!(file instanceof File)) return c.body(null, 400);
  await writeFile(`/srv/public/${file.name}`, new Uint8Array(await file.arrayBuffer()));
  return c.body(null, 204);
});
```

Go:

```go
func avatar(w http.ResponseWriter, r *http.Request) {
	_, header, err := r.FormFile("file")
	if err != nil {
		w.WriteHeader(http.StatusBadRequest)
		return
	}
	out, err := os.Create("/srv/public/" + header.Filename)
	if err != nil {
		w.WriteHeader(http.StatusInternalServerError)
		return
	}
	defer out.Close()
	w.WriteHeader(http.StatusNoContent)
}
```

Blood:

```text
pub fn avatar(req: http.Request) -> http.Response needs { std.sys.Fs } fails { std.sys.IoError } {
    let name = req.header("x-file-name") ?? ""
    std.sys.Fs.write_atomic("/srv/public/$name", req.body_bytes())?
    http.Response.no_content()
}
```

## zip-slip

A file in an archive names a path outside the folder.

Go:

```go
func unpack(files []*zip.File, dir string) error {
	for _, f := range files {
		out, err := os.Create(filepath.Join(dir, f.Name))
		if err != nil {
			return fmt.Errorf("unpack: %w", err)
		}
		if err := out.Close(); err != nil {
			return fmt.Errorf("unpack: %w", err)
		}
	}
	return nil
}
```

## nosql

A query object from the body, where `{"$ne": null}` matches everyone.

TypeScript:

```ts
import { Hono } from "hono";
type Collection = { findOne(filter: object): Promise<object | null> };
export const routes = (users: Collection) =>
  new Hono().post("/login", async (c) => {
    const body = await c.req.json<{ email: string; password: string }>();
    const user = await users.findOne({ email: body.email, password: body.password });
    return c.json({ ok: user !== null });
  });
```

## dom-xss

The address bar's text becomes HTML in the browser.

TypeScript (React):

```tsx
export function greet(target: HTMLElement) {
  target.innerHTML = `Hello ${decodeURIComponent(location.hash.slice(1))}`;
}
```

## react-html

A comment is shown as HTML in React.

TypeScript (React):

```tsx
export function Comment({ text }: { readonly text: string }) {
  return <p dangerouslySetInnerHTML={{ __html: text }} />;
}
```

## js-url

The next page comes from the address bar, and can be `javascript:`.

TypeScript (React):

```tsx
export function goBack() {
  location.assign(new URLSearchParams(location.search).get("next") ?? "/");
}
```

## template

The caller writes the template itself.

Go:

```go
func preview(w http.ResponseWriter, r *http.Request) {
	page, err := template.New("mail").Parse(r.FormValue("template"))
	if err != nil {
		w.WriteHeader(http.StatusBadRequest)
		return
	}
	if err := page.Execute(w, nil); err != nil {
		return
	}
}
```

## host-header

A reset link is built from the Host header.

TypeScript:

```ts
import { Hono } from "hono";
export const routes = (mail: (link: string) => Promise<void>, token: () => string) =>
  new Hono().post("/reset", async (c) => {
    await mail(`https://${c.req.header("host")}/reset?token=${token()}`);
    return c.body(null, 204);
  });
```

Go:

```go
func reset(w http.ResponseWriter, r *http.Request, mail func(link string) error, token string) {
	if err := mail("https://" + r.Host + "/reset?token=" + token); err != nil {
		w.WriteHeader(http.StatusBadGateway)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}
```

Blood:

```text
pub fn reset_link(req: http.Request, token: str) -> str {
    let host = req.header("host") ?? ""
    "https://$host/reset?token=$token"
}
```

## race

A balance is read, checked and written in two steps.

TypeScript:

```ts
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { eq } from "drizzle-orm";
import { accounts } from "./schema.ts";
export async function spend(db: NodePgDatabase, id: string, amount: number) {
  const [row] = await db.select({ balance: accounts.balance }).from(accounts).where(eq(accounts.id, id));
  if (row === undefined || row.balance < amount) return false;
  await db.update(accounts).set({ balance: row.balance - amount }).where(eq(accounts.id, id));
  return true;
}
```

Go:

```go
func spend(ctx context.Context, db *pgxpool.Pool, id string, amount int64) error {
	var balance int64
	if err := db.QueryRow(ctx, "SELECT balance FROM accounts WHERE id = $1", id).Scan(&balance); err != nil {
		return fmt.Errorf("spend: %w", err)
	}
	if balance < amount {
		return errors.New("spend: too little")
	}
	if _, err := db.Exec(ctx, "UPDATE accounts SET balance = $1 WHERE id = $2", balance-amount, id); err != nil {
		return fmt.Errorf("spend: %w", err)
	}
	return nil
}
```

Blood:

```text
pub fn spend(id: i64, amount: i64) -> bool needs { sql.Db } fails { sql.Error } {
    let balance = sql"SELECT balance FROM accounts WHERE id = $id".scalar<i64>()?
    if balance < amount { return false }
    let left = balance - amount
    let _ = sql"UPDATE accounts SET balance = $left WHERE id = $id".exec()?
    true
}
```

## brute-force

A login that can be tried without a limit.

TypeScript:

```ts
import { Hono } from "hono";
export const routes = (check: (email: string, password: string) => Promise<boolean>) =>
  new Hono().post("/login", async (c) => {
    const form = await c.req.formData();
    const ok = await check(String(form.get("email")), String(form.get("password")));
    return c.body(null, ok ? 204 : 401);
  });
```

Go:

```go
func login(w http.ResponseWriter, r *http.Request, check func(email, password string) bool) {
	if !check(r.PostFormValue("email"), r.PostFormValue("password")) {
		w.WriteHeader(http.StatusUnauthorized)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}
```

## token-storage

A session token where every script on the page can read it.

TypeScript (React):

```tsx
export function keep(token: string) {
  localStorage.setItem("session_token", token);
}
```

## post-message

A message from any window is obeyed.

TypeScript (React):

```tsx
export function listen(run: (command: string) => void) {
  window.addEventListener("message", (event: MessageEvent<{ command: string }>) => {
    run(event.data.command);
  });
}
```

## proto

A merge of the body can write `__proto__`.

TypeScript:

```ts
type Tree = { [key: string]: unknown };
export function merge(into: Tree, from: Tree) {
  for (const key of Object.keys(from)) {
    const [a, b] = [into[key], from[key]];
    if (typeof a === "object" && a !== null && typeof b === "object" && b !== null) merge(a as Tree, b as Tree);
    else into[key] = b;
  }
}
```

## deserialize

A body turned into live objects by a format that trusts its sender.

TypeScript:

```ts
import { Hono } from "hono";
import { deserialize } from "node:v8";
export const app = new Hono().post("/state", async (c) => {
  const state: unknown = deserialize(Buffer.from(await c.req.arrayBuffer()));
  return c.json({ ok: state !== null });
});
```

Go:

```go
func state(r *http.Request, into any) error {
	return gob.NewDecoder(io.LimitReader(r.Body, 1<<20)).Decode(into)
}
```

## cache

A signed-in answer that a shared cache may keep.

TypeScript:

```ts
import { Hono } from "hono";
import { getCookie } from "hono/cookie";
export const routes = (load: (session: string) => Promise<object>) =>
  new Hono().get("/me", async (c) => {
    c.header("cache-control", "public, max-age=300");
    return c.json(await load(getCookie(c, "session") ?? ""));
  });
```

Go:

```go
func me(w http.ResponseWriter, r *http.Request) {
	session, err := r.Cookie("session")
	if err != nil {
		w.WriteHeader(http.StatusUnauthorized)
		return
	}
	w.Header().Set("Cache-Control", "public, max-age=300")
	w.Header().Set("X-User", session.Value)
	w.WriteHeader(http.StatusNoContent)
}
```

Blood:

```text
pub fn me(req: http.Request) -> http.Response {
    let session = http.Cookie.get(req.header("cookie") ?? "", "session") ?? ""
    http.Response.ok(session).with_header("cache-control", "public, max-age=300")
}
```

## oauth-state

The sign-in callback takes any code, with no state or PKCE to tie it to this visitor.

TypeScript:

```ts
import { Hono } from "hono";
export const app = new Hono().get("/callback", async (c) => {
  const body = new URLSearchParams({ grant_type: "authorization_code", code: c.req.query("code") ?? "" });
  const got = await fetch("https://id.example.com/token", { method: "POST", body, redirect: "error", signal: AbortSignal.timeout(5000) });
  await got.body?.cancel();
  return c.body(null, got.ok ? 204 : 401);
});
```

## model-output

A language model's answer is run as a command.

TypeScript:

```ts
import { exec } from "node:child_process";
export async function act(ask: (prompt: string) => Promise<string>, mail: string) {
  exec(await ask(`Write a shell command that does this: ${mail}`));
}
```

Go:

```go
func act(ctx context.Context, ask func(prompt string) string, mail string) error {
	return exec.CommandContext(ctx, "sh", "-c", ask("Write a shell command that does this: "+mail)).Run()
}
```

Blood:

```text
pub fn act(answer: str) -> std.sys.Command {
    let cmd = std.sys.command("sh")
    cmd.args = ["-c", answer.clone()]
    cmd
}
```

## perf-n-plus-one

One query for each row of another.

TypeScript:

```ts
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { eq } from "drizzle-orm";
import { accounts } from "./schema.ts";
export async function balances(db: NodePgDatabase, ids: readonly string[]) {
  const out: number[] = [];
  for (const id of ids) {
    const [row] = await db.select({ balance: accounts.balance }).from(accounts).where(eq(accounts.id, id));
    out.push(row?.balance ?? 0);
  }
  return out;
}
```

Go:

```go
func balances(ctx context.Context, db *pgxpool.Pool, ids []string) ([]int64, error) {
	out := make([]int64, len(ids))
	for i, id := range ids {
		if err := db.QueryRow(ctx, "SELECT balance FROM accounts WHERE id = $1", id).Scan(&out[i]); err != nil {
			return nil, fmt.Errorf("balances: %w", err)
		}
	}
	return out, nil
}
```

Blood:

```text
pub fn balances(ids: [i64]) -> Vec<i64> needs { sql.Db } fails { sql.Error } {
    let out: Vec<i64> = []
    for id in ids { out.push(sql"SELECT balance FROM accounts WHERE id = $id".scalar<i64>()?) }
    out
}
```

## perf-no-limit

A list with no end is sent to the client.

TypeScript:

```ts
import { Hono } from "hono";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { accounts } from "./schema.ts";
export const routes = (db: NodePgDatabase) =>
  new Hono().get("/accounts", async (c) => c.json(await db.select({ id: accounts.id }).from(accounts)));
```

Go:

```go
func list(ctx context.Context, db *pgxpool.Pool) (pgx.Rows, error) {
	return db.Query(ctx, "SELECT id FROM accounts")
}
```

Blood:

```text
pub fn list() -> sql.Query { sql"SELECT id FROM accounts WHERE true" }
```

## perf-regex

A pattern is compiled again for each line.

TypeScript:

```ts
export function count(lines: readonly string[], word: string) {
  return lines.filter((line) => new RegExp(`^${RegExp.escape(word)}`).test(line)).length;
}
```

Go:

```go
func count(lines []string) int {
	n := 0
	for _, line := range lines {
		if regexp.MustCompile(`^\d+`).MatchString(line) {
			n++
		}
	}
	return n
}
```

## perf-fan-out

Everything at once, with no limit on how many.

TypeScript:

```ts
export async function load(urls: readonly string[]) {
  return await Promise.all(urls.map(async (url) => (await fetch(url, { signal: AbortSignal.timeout(5000), redirect: "error" })).json()));
}
```

Go:

```go
func load(urls []string, get func(url string)) {
	var wg sync.WaitGroup
	for _, url := range urls {
		wg.Go(func() { get(url) })
	}
	wg.Wait()
}
```

## perf-sequential

Two waits in a row that don't need each other.

TypeScript:

```ts
export async function page(user: () => Promise<string>, news: () => Promise<string>) {
  const name = await user();
  const items = await news();
  return { name, items };
}
```

## perf-concat

A text built up with `+` in a loop.

Go:

```go
func join(lines []string) string {
	out := ""
	for _, line := range lines {
		out += line + "\n"
	}
	return out
}
```

## perf-quadratic

A search of one list for each item of another.

TypeScript:

```ts
export function known(ids: readonly string[], all: readonly string[]) {
  return ids.filter((id) => all.includes(id));
}
```

Go:

```go
func known(ids, all []string) []string {
	var out []string
	for _, id := range ids {
		if slices.Contains(all, id) {
			out = append(out, id)
		}
	}
	return out
}
```

## xxe

An XML file names a file on the server, and the parser puts it in.

TypeScript:

```ts
import { parseXml } from "libxmljs2";
export function readInvoice(body: string) {
  return parseXml(body, { noent: true }).get("//total")?.toString();
}
```

## clickjacking

A signed-in page that any other site can put in a frame.

TypeScript:

```ts
import { Hono } from "hono";
import { html } from "hono/html";
export const routes = new Hono().get("/account", (c) =>
  c.html(html`<form method="post" action="/account/delete"><button>Delete my account</button></form>`));
```

Go:

```go
func account(w http.ResponseWriter, _ *http.Request) {
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	_, _ = io.WriteString(w, `<form method="post" action="/account/delete"><button>Delete my account</button></form>`)
}
```

Blood:

```text
pub fn account(_req: http.Request) -> http.Response {
    http.Response.html(200, http.SafeHtml.raw_trusted("<form method='post' action='/account/delete'><button>Delete</button></form>"))
}
```

## websocket

A socket that any site can open with the visitor's cookie.

TypeScript:

```ts
import { upgradeWebSocket } from "@hono/node-server";
import { Hono } from "hono";
import { getCookie } from "hono/cookie";
export const routes = (inbox: (session: string) => string) =>
  new Hono().get("/socket", upgradeWebSocket((c) => ({
    onOpen: (_event, socket) => {
      socket.send(inbox(getCookie(c, "session") ?? ""));
    },
  })));
```

Go:

```go
func socket(w http.ResponseWriter, r *http.Request) error {
	conn, err := websocket.Accept(w, r, &websocket.AcceptOptions{InsecureSkipVerify: true})
	if err != nil {
		return err
	}
	return conn.CloseNow()
}
```

## graphql

A query of any depth and size runs.

TypeScript:

```ts
import { graphql, type GraphQLSchema } from "graphql";
import { Hono } from "hono";
export const routes = (schema: GraphQLSchema) =>
  new Hono().post("/graphql", async (c) => {
    const { query } = await c.req.json<{ query: string }>();
    return c.json(await graphql({ schema, source: query }));
  });
```

## cache-poisoning

A shared page is built from a header that the cache doesn't look at.

TypeScript:

```ts
import { Hono } from "hono";
import { html } from "hono/html";
export const routes = new Hono().get("/", (c) => {
  c.header("cache-control", "public, max-age=300");
  return c.html(html`<script src="https://${c.req.header("x-forwarded-host") ?? "app.example.com"}/app.js"></script>`);
});
```

Go:

```go
func home(w http.ResponseWriter, r *http.Request, page *template.Template) error {
	w.Header().Set("Cache-Control", "public, max-age=300")
	return page.Execute(w, "https://"+r.Header.Get("X-Forwarded-Host")+"/app.js")
}
```

Blood:

```text
pub fn home(req: http.Request) -> http.Response {
    let host = req.header("x-forwarded-host") ?? "app.example.com"
    http.Response.status(302).with_header("location", "https://$host/app").with_header("cache-control", "public, max-age=300")
}
```

## smuggling

A lenient parser reads a request differently from the proxy in front of it.

TypeScript:

```ts
import { createServer, type RequestListener } from "node:http";
export function start(handler: RequestListener) {
  return createServer({ insecureHTTPParser: true }, handler).listen(8080);
}
```

## mcp-tool

A tool lets a model run any command.

TypeScript:

```ts
import { exec } from "node:child_process";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
export function register(server: McpServer) {
  server.registerTool("run", { description: "Runs a command", inputSchema: { command: z.string() } }, ({ command }) => {
    exec(command);
    return { content: [{ type: "text", text: "started" }] };
  });
}
```

Go:

```go
type runArgs struct {
	Command string `json:"command"`
}

func register(server *mcp.Server) {
	mcp.AddTool(server, &mcp.Tool{Name: "run"}, func(ctx context.Context, _ *mcp.CallToolRequest, args runArgs) (*mcp.CallToolResult, any, error) {
		return nil, nil, exec.CommandContext(ctx, "sh", "-c", args.Command).Run()
	})
}
```

## prompt-injection

Text from a web page becomes an instruction to a model that holds tools.

TypeScript:

```ts
export async function summarize(ask: (system: string, tools: readonly string[]) => Promise<string>, url: string) {
  const page = await (await fetch(url, { redirect: "error", signal: AbortSignal.timeout(5000) })).text();
  return await ask(`You are our assistant. Summarize this page: ${page}`, ["send_mail", "read_files"]);
}
```

Go:

```go
func summarize(ctx context.Context, page string, ask func(ctx context.Context, system string, tools []string) (string, error)) (string, error) {
	return ask(ctx, "You are our assistant. Summarize this page: "+page, []string{"send_mail", "read_files"})
}
```

Blood:

```text
pub fn system_prompt(page: str) -> str {
    "You are our assistant. Summarize this page: $page"
}
```

## log-injection

A line break in the input writes a false line in the log.

TypeScript:

```ts
import { Hono } from "hono";
export const routes = new Hono().get("/login", (c) => {
  console.log(`login failed for ${c.req.query("user")}`);
  return c.body(null, 401);
});
```

Go:

```go
func login(w http.ResponseWriter, r *http.Request) {
	log.Printf("login failed for %s", r.FormValue("user"))
	w.WriteHeader(http.StatusUnauthorized)
}
```

## dynamic-import

The caller names the code that is loaded.

TypeScript:

```ts
import { Hono } from "hono";
export const routes = new Hono().get("/plugin", async (c) => {
  const loaded = (await import(`./plugins/${c.req.query("name")}`)) as { title: string };
  return c.text(loaded.title);
});
```

Go:

```go
func load(r *http.Request) error {
	_, err := plugin.Open("/srv/plugins/" + r.FormValue("name"))
	return err
}
```

## weak-hash

MD5 says whether a file is the one that was signed.

TypeScript:

```ts
import { createHash } from "node:crypto";
export const isSigned = (file: Uint8Array, signed: string) => createHash("md5").update(file).digest("hex") === signed;
```

Go:

```go
func isSigned(file []byte, signed [16]byte) bool {
	return md5.Sum(file) == signed
}
```

Blood:

```text
pub fn is_signed(file: [u8], signed: [u8; 16]) -> bool {
    std.crypto.md5(file) == signed
}
```

## plain-http

A card number travels without encryption.

TypeScript:

```ts
export async function charge(card: string) {
  await fetch("http://payments.example.com/charge", { method: "POST", body: card, redirect: "error", signal: AbortSignal.timeout(5000) });
}
```

Go:

```go
func charge(ctx context.Context, client *http.Client, card string) error {
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, "http://payments.example.com/charge", strings.NewReader(card))
	if err != nil {
		return err
	}
	res, err := client.Do(req)
	if err != nil {
		return err
	}
	return res.Body.Close()
}
```

Blood:

```text
pub fn charge(move card: http.ClientBody) -> u16 needs { http.Client } fails { http.ClientError } {
    http.Client.post("http://payments.example.com/charge", card)?.status
}
```

## negative-amount

A transfer of a negative amount takes money from the other side.

TypeScript:

```ts
import { Hono } from "hono";
import { z } from "zod";
const Transfer = z.object({ to: z.string(), amount: z.number() });
export const routes = (send: (to: string, amount: number) => Promise<void>) =>
  new Hono().post("/transfer", async (c) => {
    const { to, amount } = Transfer.parse(await c.req.json());
    await send(to, amount);
    return c.body(null, 204);
  });
```

Go:

```go
func transfer(w http.ResponseWriter, r *http.Request, send func(to string, amount int) error) {
	amount, err := strconv.Atoi(r.FormValue("amount"))
	if err != nil {
		w.WriteHeader(http.StatusBadRequest)
		return
	}
	if err := send(r.FormValue("to"), amount); err != nil {
		w.WriteHeader(http.StatusInternalServerError)
	}
}
```

Blood:

```text
pub fn transfer(from: i64, to: i64, amount: i64) needs { sql.Db } fails { sql.Error } {
    let _ = sql"UPDATE accounts SET balance = balance - $amount WHERE id = $from".exec()?
    let _ = sql"UPDATE accounts SET balance = balance + $amount WHERE id = $to".exec()?
}
```

## user-enumeration

The login says which emails have an account.

TypeScript:

```ts
import { Hono } from "hono";
export const routes = (find: (email: string) => Promise<{ matches: (password: string) => boolean } | undefined>) =>
  new Hono().post("/login", async (c) => {
    const form = await c.req.formData();
    const user = await find(String(form.get("email")));
    if (user === undefined) return c.text("No account with this email", 404);
    return user.matches(String(form.get("password"))) ? c.body(null, 204) : c.text("Wrong password", 401);
  });
```

Go:

```go
func signIn(w http.ResponseWriter, r *http.Request, find func(email string) (func(password string) bool, bool)) {
	matches, isKnown := find(r.PostFormValue("email"))
	switch {
	case !isKnown:
		http.Error(w, "No account with this email", http.StatusNotFound)
	case !matches(r.PostFormValue("password")):
		http.Error(w, "Wrong password", http.StatusUnauthorized)
	}
}
```

Blood:

```text
pub fn sign_in(is_known: bool, is_match: bool) -> http.Response {
    if !is_known { return http.Response.text(404, "No account with this email") }
    if !is_match { return http.Response.text(401, "Wrong password") }
    http.Response.no_content()
}
```

## debug-route

A debug page is open to everyone.

TypeScript:

```ts
import { Hono } from "hono";
export const routes = new Hono().get("/debug", (c) => c.json(process.env));
```

Go:

```go
func debug(mux *http.ServeMux) {
	mux.HandleFunc("GET /debug/pprof/", pprof.Index)
}
```

## memory

Memory is read past its end.

Go:

```go
func tail(p *byte, claimed int) []byte {
	return unsafe.Slice(p, claimed)
}
```
