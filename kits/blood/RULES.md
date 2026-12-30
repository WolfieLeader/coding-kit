# Blood rules

Each check of the kit: why it's there, what it reports, and what to write instead. [The rules of `blood lint`](#rules-of-blood-lint) are at the end.

`blood test` runs every example. `blood check` and `blood lint` accept the bad ones, so only this kit catches them.

## sql-all-rows

**Severity:** 🔴 Critical

A `DELETE` or an `UPDATE` with no `WHERE` changes the whole table.

❌ Every task gets this title:

```blood
pub fn rename(title: str) -> i64 needs { sql.Db } fails { sql.Error } {
    sql"UPDATE tasks SET title = $title".exec()?
}
```

❌ With `.None`, no `WHERE` is left, and every task goes:

```blood
pub fn remove(owner: Option<str>) -> i64 needs { sql.Db } fails { sql.Error } {
    let filter = sql.where_all([sql.opt(owner, |o| sql.eq(sql.ident("owner"), o))])
    sql"DELETE FROM tasks $filter".exec()?
}
```

❌ The list of filters can stay empty, which leaves no `WHERE` either:

```blood
pub fn remove_some(owner: Option<str>) -> i64 needs { sql.Db } fails { sql.Error } {
    let filters: Vec<sql.Query> = []
    if owner is .Some(name) { filters.push(sql"owner = $name") }
    sql"DELETE FROM tasks ${sql.where_all(filters)}".exec()?
}
```

❌ The query is in a constant:

```blood
const CLEAR: str = "DELETE FROM tasks"

pub fn clear() -> i64 needs { sql.Db } fails { sql.Error } { sql.exec(CLEAR, [])? }
```

❌ The transaction runs it as a piece of SQL:

```blood
pub fn clear() needs { sql.Db } fails { sql.Error } {
    sql.tx(|mut tx: sql.Tx| -> () {
        let _ = tx.exec(sql.unsafe_raw("DELETE FROM tasks"))?
    })?
}
```

✅ Say which rows, and write `WHERE true` when you mean all of them:

```blood
pub fn rename(id: i64, title: str) -> i64 needs { sql.Db } fails { sql.Error } {
    sql"UPDATE tasks SET title = $title WHERE id = $id".exec()?
}

pub fn clear() -> i64 needs { sql.Db } fails { sql.Error } {
    sql"DELETE FROM tasks WHERE true".exec()?
}
```

✅ Start the list with a filter that is always there, or stop when it is empty:

```blood
pub fn remove_some(team: i64, owner: Option<str>) -> i64 needs { sql.Db } fails { sql.Error } {
    let filters: Vec<sql.Query> = [sql"team = $team"]
    if owner is .Some(name) { filters.push(sql"owner = $name") }
    sql"DELETE FROM tasks ${sql.where_all(filters)}".exec()?
}
```

## sql-text

**Severity:** 🔴 Critical

A value inside the text of a query becomes a part of the query. The name `' OR true --` then deletes every user.

❌ The name is pasted in:

```blood
pub fn remove(name: str) -> i64 needs { sql.Db } fails { sql.Error } {
    sql.exec("DELETE FROM users WHERE name = '$name'", [])?
}
```

❌ The text goes through our own function, whose callers now have to give it a fixed text:

```blood
priv fn run(text: str) -> i64 needs { sql.Db } fails { sql.Error } {
    sql.exec(text, [])?
}

pub fn remove(name: str) -> i64 needs { sql.Db } fails { sql.Error } {
    run("DELETE FROM users WHERE name = '$name'")?
}
```

❌ A builder joins the text and the name:

```blood
pub fn remove(name: str) -> i64 needs { sql.Db } fails { sql.Error } {
    let text = std.text.Builder.new()
    text.push_str("DELETE FROM users WHERE name = '")
    text.push_str(name)
    text.push_str("'")
    sql.exec(text.to_str(), [])?
}
```

✅ With `sql` before the text, the name is sent beside the query:

```blood
pub fn remove(name: str) -> i64 needs { sql.Db } fails { sql.Error } {
    sql"DELETE FROM users WHERE name = $name".exec()?
}
```

✅ What can't be a value, such as `DESC`, comes from a function that picks between fixed texts. A number is fine too:

```blood
@derive(Copy)
pub enum Order {
    Newest
    Oldest
}

priv fn direction(order: Order) -> str {
    match order {
        .Newest => "DESC"
        .Oldest => "ASC"
    }
}

pub fn page(order: Order, from: u64) -> sql.Query {
    sql.unsafe_raw("ORDER BY id ${direction(order)} LIMIT 20 OFFSET $from")
}
```

## sql-invalid

**Severity:** 🟡 Medium

To the compiler a query is only text. This check gives it to Blood's own SQLite, with the tables that your code creates.

❌ The column is `title`:

```blood
pub fn migrate() -> i64 needs { sql.Db } fails { sql.Error } {
    sql"CREATE TABLE tasks (id INTEGER PRIMARY KEY, title TEXT NOT NULL)".exec()?
}

pub fn title(id: i64) -> Option<str> needs { sql.Db } fails { sql.Error } {
    sql"SELECT name FROM tasks WHERE id = $id".scalar_opt<str>()?
}
```

✅ The column that is there:

```blood
pub fn migrate() -> i64 needs { sql.Db } fails { sql.Error } {
    sql"CREATE TABLE tasks (id INTEGER PRIMARY KEY, title TEXT NOT NULL)".exec()?
}

pub fn title(id: i64) -> Option<str> needs { sql.Db } fails { sql.Error } {
    sql"SELECT title FROM tasks WHERE id = $id".scalar_opt<str>()?
}
```

## sql-select-star

**Severity:** 🟡 Medium

`SELECT *` and `RETURNING *` read every column from disk and return it, including sensitive columns such as `password_hash` added in a later migration. `COUNT(*)` and `EXISTS (SELECT * ...)` read no columns and stay silent.

❌ Reads every column:

```blood
pub fn list_tasks() -> sql.Query {
    sql"SELECT * FROM tasks ORDER BY id LIMIT 50"
}
```

✅ Name the columns you need:

```blood
pub fn list_tasks() -> sql.Query {
    sql"SELECT id, title FROM tasks ORDER BY id LIMIT 50"
}
```

## sql-null

**Severity:** 🟡 Medium

In SQL nothing equals `NULL`, not even `NULL`. A query with `= NULL` finds no row, and gives no error.

❌ It counts 0, always:

```blood
pub fn count_open() -> i64 needs { sql.Db } fails { sql.Error } {
    sql"SELECT count(*) FROM tasks WHERE done_at = NULL".scalar<i64>()?
}
```

❌ `.None` becomes `NULL`:

```blood
pub fn count_children(parent: Option<i64>) -> i64 needs { sql.Db } fails { sql.Error } {
    sql"SELECT count(*) FROM tasks WHERE parent_id = $parent".scalar<i64>()?
}
```

✅ Ask with `IS`:

```blood
pub fn count_open() -> i64 needs { sql.Db } fails { sql.Error } {
    sql"SELECT count(*) FROM tasks WHERE done_at IS NULL".scalar<i64>()?
}

pub fn count_children(parent: Option<i64>) -> i64 needs { sql.Db } fails { sql.Error } {
    sql"SELECT count(*) FROM tasks WHERE parent_id IS $parent".scalar<i64>()?
}
```

## sql-not-in

**Severity:** 🟡 Medium

One `NULL` in the inner query, and `NOT IN` finds no row at all.

❌ The first task with no parent makes this 0:

```blood
pub fn migrate() -> i64 needs { sql.Db } fails { sql.Error } {
    sql"CREATE TABLE tasks (id INTEGER PRIMARY KEY, parent_id INTEGER)".exec()?
}

pub fn count_leaves() -> i64 needs { sql.Db } fails { sql.Error } {
    sql"SELECT count(*) FROM tasks WHERE id NOT IN (SELECT parent_id FROM tasks)".scalar<i64>()?
}
```

✅ `NOT EXISTS` has no such trap:

```blood
pub fn migrate() -> i64 needs { sql.Db } fails { sql.Error } {
    sql"CREATE TABLE tasks (id INTEGER PRIMARY KEY, parent_id INTEGER)".exec()?
}

pub fn count_leaves() -> i64 needs { sql.Db } fails { sql.Error } {
    sql"SELECT count(*) FROM tasks t WHERE NOT EXISTS (SELECT 1 FROM tasks c WHERE c.parent_id = t.id)".scalar<i64>()?
}
```

## sql-and-or

**Severity:** 🟠 High

`AND` goes before `OR`. A search that someone adds with `OR` leaves the customer's own rows, and counts everyone's.

❌ It also finds the notes of other customers:

```blood
pub fn count(owner: i64, text: str) -> i64 needs { sql.Db } fails { sql.Error } {
    sql"SELECT count(*) FROM notes WHERE owner_id = $owner AND title = $text OR body = $text".scalar<i64>()?
}
```

✅ Brackets say what belongs together:

```blood
pub fn count(owner: i64, text: str) -> i64 needs { sql.Db } fails { sql.Error } {
    sql"SELECT count(*) FROM notes WHERE owner_id = $owner AND (title = $text OR body = $text)".scalar<i64>()?
}
```

## sql-no-order

**Severity:** 🟡 Medium

A database gives rows in any order it likes. With pages, one row then shows up twice and another never.

❌ Any 20 rows:

```blood
pub fn page(from: i64) -> sql.Query {
    sql"SELECT id, title FROM tasks LIMIT 20 OFFSET $from"
}
```

✅ Order by a column that has no equal values:

```blood
pub fn page(from: i64) -> sql.Query {
    sql"SELECT id, title FROM tasks ORDER BY id LIMIT 20 OFFSET $from"
}
```

## sql-required-column

**Severity:** 🟡 Medium

The change works in a test, because the table is empty. In production the table has rows, and what would they get?

A migration that has already run stays as it is: Blood stops with `MigrationMismatch` when one changes. [Allow the check in that file](README.md#quick-start), and write the next one right.

❌ It fails on the first table with a row:

```blood
pub fn changes() -> Vec<sql.Migration> {
    [sql.Migration { version: 2, name: "city", up: "ALTER TABLE users ADD COLUMN city TEXT NOT NULL" }]
}
```

✅ Say what the old rows get:

```blood
pub fn changes() -> Vec<sql.Migration> {
    [sql.Migration { version: 2, name: "city", up: "ALTER TABLE users ADD COLUMN city TEXT NOT NULL DEFAULT ''" }]
}
```

## sql-tx

**Severity:** 🟠 High

A rollback undoes what ran in the transaction. A plain `sql"...".exec()` in the block of `sql.tx` takes another connection, so what it did stays. With one connection to write, it waits for a transaction that waits for it.

❌ When the second query fails, the money has already left the first account:

```blood
pub fn pay(from: i64, to: i64) needs { sql.Db } fails { sql.Error } {
    sql.tx(|mut tx: sql.Tx| -> () {
        let _ = sql"UPDATE accounts SET cents = cents - 1 WHERE id = $from".exec()?
        let _ = tx.exec(sql"UPDATE accounts SET cents = cents + 1 WHERE id = $to")?
    })?
}
```

❌ A function that asks for `sql.Db` gets the one outside:

```blood
priv fn debit(id: i64) needs { sql.Db } fails { sql.Error } {
    let _ = sql"UPDATE accounts SET cents = cents - 1 WHERE id = $id".exec()?
}

pub fn pay(from: i64, to: i64) needs { sql.Db } fails { sql.Error } {
    sql.tx(|mut tx: sql.Tx| -> () {
        debit(from)?
        let _ = tx.exec(sql"UPDATE accounts SET cents = cents + 1 WHERE id = $to")?
    })?
}
```

✅ Give each query to `tx`. `sql.InTx` puts a function's queries in the transaction:

```blood
priv fn debit(id: i64) needs { sql.Db } fails { sql.Error } {
    let _ = sql"UPDATE accounts SET cents = cents - 1 WHERE id = $id".exec()?
}

pub fn pay(from: i64, to: i64) needs { sql.Db } fails { sql.Error } {
    sql.tx(|mut tx: sql.Tx| -> () {
        provide { sql.InTx(tx.id()) } { debit(from)? }
        let _ = tx.exec(sql"UPDATE accounts SET cents = cents + 1 WHERE id = $to")?
    })?
}
```

✅ A function that is only called this way can open a transaction of its own, which is a part of the one around it:

```blood
priv fn close(id: i64) needs { sql.Db } fails { sql.Error } {
    sql.tx(|mut tx: sql.Tx| -> () {
        let _ = tx.exec(sql"DELETE FROM entries WHERE account_id = $id")?
        let _ = sql"DELETE FROM accounts WHERE id = $id".exec()?
    })?
}

pub fn close_both(from: i64, to: i64) needs { sql.Db } fails { sql.Error } {
    sql.tx(|mut tx: sql.Tx| -> () {
        provide { sql.InTx(tx.id()) } {
            close(from)?
            close(to)?
        }
    })?
}
```

## shell-text

**Severity:** 🔴 Critical

A value inside a shell script becomes a part of the script. The folder `x; rm -rf ~` then runs `rm`.

❌ The shell reads the folder's name as code:

```blood
pub fn list(dir: str) -> std.sys.Command {
    let cmd = std.sys.command("sh")
    cmd.args = ["-c", "ls $dir | wc -l"]
    cmd
}
```

❌ Quotes don't help, because a `'` in the name ends them:

```blood
pub fn count(dir: str) -> std.sys.Command {
    let cmd = std.sys.command("docker")
    cmd.args = ["exec", "web", "sh", "-c", "ls '$dir' | wc -l"]
    cmd
}
```

✅ Leave the shell out, or give it the value beside the script. `std.os.shell_quote` is right too, where a script has to be one text:

```blood
pub fn list(dir: str) -> std.sys.Command {
    let cmd = std.sys.command("ls")
    cmd.args = ["--", dir.clone()]
    cmd
}

pub fn count(dir: str) -> std.sys.Command {
    let cmd = std.sys.command("sh")
    cmd.args = ["-c", "ls \"$$1\" | wc -l", "sh", dir.clone()]
    cmd
}

pub fn count_there(host: str, dir: str) -> std.sys.Command {
    let cmd = std.sys.command("docker")
    cmd.args = ["exec", host.clone(), "sh", "-c", "ls ${std.os.shell_quote(dir)} | wc -l"]
    cmd
}
```

## file-path

**Severity:** 🟠 High

The name `../../etc/passwd` walks out of the folder that it is joined to. A name comes from the caller by a parameter, the query, a header, a form or a JSON body.

❌ The caller names the file:

```blood
pub fn download(req: http.Request) -> str needs { std.sys.Fs } fails { std.sys.IoError, std.Malformed } {
    std.sys.Fs.read_text("/srv/files/${req.param(0) ?? ""}")?
}
```

❌ Our own function opens it, and nobody looks at the name:

```blood
priv fn read(name: str) -> str needs { std.sys.Fs } fails { std.sys.IoError, std.Malformed } {
    std.sys.Fs.read_text("/srv/files/$name")?
}

pub fn download(req: http.Request) -> str needs { std.sys.Fs } fails { std.sys.IoError, std.Malformed } {
    read(req.param(0) ?? "")?
}
```

❌ `std.path.join` drops the folder when the name is `/etc/passwd`, which has no `..`:

```blood
priv fn path_of(name: str) -> str { std.path.join("/srv/files", name) }

pub fn download(req: http.Request) -> Option<str> needs { std.sys.Fs } fails { std.sys.IoError, std.Malformed } {
    let name = req.param(0) ?? ""
    if name.contains("..") { return .None }
    .Some(std.sys.Fs.read_text(path_of(name))?)
}
```

❌ `/srv/files-old` starts with `/srv/files` too:

```blood
pub fn download(req: http.Request) -> Option<str> needs { std.sys.Fs } fails { std.sys.IoError, std.Malformed } {
    let path = std.path.normalize("/srv/files/${req.param(0) ?? ""}")
    if !path.starts_with("/srv/files") { return .None }
    .Some(std.sys.Fs.read_text(path)?)
}
```

✅ Refuse a name with a `/` or a `..` in it, or keep only the last part of it. For a path with folders in it, normalize it and compare its start with the folder and a `/`:

```blood
pub fn download(req: http.Request) -> Option<str> needs { std.sys.Fs } fails { std.sys.IoError, std.Malformed } {
    let name = req.param(0) ?? ""
    if name.contains("/") || name.contains("..") { return .None }
    .Some(std.sys.Fs.read_text("/srv/files/$name")?)
}

pub fn remove(req: http.Request) needs { std.sys.Fs } fails { std.sys.IoError, std.NotFound } {
    let name = std.path.file_name(req.param(0) ?? "")?
    std.sys.Fs.remove("/srv/files/$name")?
}

pub fn inside(req: http.Request) -> Option<str> needs { std.sys.Fs } fails { std.sys.IoError, std.Malformed } {
    let path = std.path.normalize("/srv/files/${req.param(0) ?? ""}")
    if !path.starts_with("/srv/files/") { return .None }
    .Some(std.sys.Fs.read_text(path)?)
}
```

## program-option

**Severity:** 🔴 Critical

A value that starts with a `-` is an option of the program, and some options run a command. The branch `--upload-pack=touch /tmp/x` makes `git fetch` do it.

❌ The branch can be an option:

```blood
pub fn fetch_branch(req: http.Request) -> std.sys.Command {
    let cmd = std.sys.command("git")
    cmd.args = ["fetch", "origin", req.param(0) ?? ""]
    cmd
}
```

❌ `std.sys.ShBuilder` starts no shell, and the branch is still an option:

```blood
pub fn fetch_branch(req: http.Request) -> std.sys.Command fails { std.sys.ShError } {
    let branch = req.param(0) ?? ""
    std.sys.ShBuilder"git fetch origin $branch"?
}
```

✅ After `--`, git takes everything as a name:

```blood
pub fn fetch_branch(req: http.Request) -> std.sys.Command {
    let cmd = std.sys.command("git")
    cmd.args = ["fetch", "origin", "--", req.param(0) ?? ""]
    cmd
}
```

✅ Or refuse a name that starts with one:

```blood
pub fn fetch_branch(req: http.Request) -> Option<std.sys.Command> {
    let branch = req.param(0) ?? ""
    if branch.starts_with("-") { return .None }
    let cmd = std.sys.command("git")
    cmd.args = ["fetch", "origin", branch]
    .Some(cmd)
}
```

## request-url

**Severity:** 🟠 High

When the caller picks the site, your server opens addresses that only it can reach, and a link to your site sends its visitor to a copy of your sign-in page.

❌ The server calls any address:

```blood
pub fn preview(req: http.Request) -> u16 needs { http.Client } fails { http.ClientError } {
    let url = req.header("x-target") ?? ""
    http.Client.get(url)?.status
}
```

❌ `//evil.example` starts with a `/` and is another site. So is `/\evil.example`, and a browser skips the tab in `/<tab>/evil.example`:

```blood
pub fn back(req: http.Request) -> http.Response {
    let to = req.header("x-next") ?? "/"
    if !to.starts_with("/") { return http.Response.status(400) }
    http.Response.status(303).with_header("location", to)
}
```

✅ Write the site, and let the caller pick what comes after it:

```blood
pub fn avatar(req: http.Request) -> u16 needs { http.Client } fails { http.ClientError } {
    http.Client.get("https://img.example.com/${req.param(0) ?? ""}.png")?.status
}
```

✅ Go back only to a page of your own. `std.url.resolve` reads the address as a browser does:

```blood
pub fn back(req: http.Request) -> http.Response fails { std.Malformed } {
    let to = std.url.resolve("https://app.example.com/", req.header("x-next") ?? "/")?
    if to.origin() != "https://app.example.com" { return http.Response.status(400) }
    http.Response.status(303).with_header("location", to.href())
}
```

## host-link

**Severity:** 🟠 High

Whoever sends a request writes its `Host` header. Someone asks for a new password in your user's name, and the email links to their site, with the token.

❌ The link goes where the header says:

```blood
pub fn reset_link(req: http.Request, token: str) -> str {
    let host = req.header("host") ?? ""
    "https://$host/reset?token=$token"
}
```

✅ The site is a setting:

```blood
pub fn reset_link(site: str, token: str) -> str {
    "https://$site/reset?token=$token"
}
```

## origin-check

**Severity:** 🟠 High

A check of a part of a name lets longer names in, and an answer that repeats the `Origin` header lets every site read it with your visitor's cookie.

❌ `evil-example.com` ends the same way:

```blood
pub fn is_own_origin(origin: str) -> bool { origin.ends_with("example.com") }
```

❌ Every site is allowed:

```blood
pub fn share(req: http.Request) -> http.Response {
    let origin = req.header("origin") ?? ""
    http.Response.no_content().with_header("access-control-allow-origin", origin)
}
```

✅ Compare all of it, or its end with the dot:

```blood
pub fn is_own_origin(origin: str) -> bool {
    origin == "https://example.com" || (origin.starts_with("https://") && origin.ends_with(".example.com"))
}
```

✅ Blood compares the header with your list:

```blood
pub fn share(req: http.Request) -> http.Response {
    let answer = http.Response.no_content()
    req.apply_cors(mut answer, http.CorsConfig { allow_origins: ["https://app.example.com"], allow_credentials: true })
    answer
}
```

## websocket-origin

**Severity:** 🟠 High

CORS doesn't cover WebSockets. A server that answers a WebSocket upgrade without checking `Origin` lets any web page open the socket with the visitor's cookies. Upgrades guarded by a `req.bearer()` token (which browser WebSockets never auto-attach, unlike cookies or cached Basic auth) stay silent.

❌ Accepts every origin:

```blood
pub fn socket(req: http.Request) -> http.Outcome fails { http.InvalidHeader } {
    let accept = http.websocket_accept_key(req.header("sec-websocket-key") ?? "")
    let head = http.ResponseHead.new(101)
        .with_header("Upgrade", "websocket")?
        .with_header("Connection", "Upgrade")?
        .with_header("Sec-WebSocket-Accept", accept)?
    http.Outcome.Upgrade { head: move head }
}
```

✅ Check `Origin` against your own list before upgrading:

```blood
priv const ORIGINS: [str; 1] = ["https://app.example.com"]

pub fn socket(req: http.Request) -> http.Outcome fails { http.InvalidHeader } {
    let origin = req.header("origin") ?? ""
    if !ORIGINS.any({ one => one == origin }) { return http.Outcome.Reply(http.Response.status(403)) }
    let accept = http.websocket_accept_key(req.header("sec-websocket-key") ?? "")
    let head = http.ResponseHead.new(101)
        .with_header("Upgrade", "websocket")?
        .with_header("Connection", "Upgrade")?
        .with_header("Sec-WebSocket-Accept", accept)?
    http.Outcome.Upgrade { head: move head }
}
```

## shared-cache

**Severity:** 🟠 High

A cache between you and your visitors keeps a `public` answer, and gives one visitor's account to the next. A positive `s-maxage` does the same, as does a positive `max-age` in `CDN-Cache-Control`, `Cloudflare-CDN-Cache-Control` or `Surrogate-Control`. The check follows cookie reads through your own functions.

❌ The answer is made from a cookie:

```blood
pub fn account(req: http.Request) -> http.Response {
    let session = http.Cookie.get(req.header("cookie") ?? "", "session") ?? ""
    http.Response.ok(session).with_header("cache-control", "public, max-age=300")
}
```

✅ Nobody else keeps it. `vary: cookie` works too, where the cache follows it:

```blood
pub fn account(req: http.Request) -> http.Response {
    let session = http.Cookie.get(req.header("cookie") ?? "", "session") ?? ""
    http.Response.ok(session).with_header("cache-control", "private, no-store")
}
```

## raw-html

**Severity:** 🟠 High

`html.Html` is Blood's promise that a text was escaped. `raw_trusted` gives it to any text, and a tag in a name then runs as code in the page.

❌ The name isn't escaped:

```blood
pub fn hello(req: http.Request) -> http.Response {
    let name = req.param(0) ?? ""
    http.Response.html(200, html.Html.raw_trusted("<p>$name</p>"))
}
```

❌ The type goes past `html.Html`:

```blood
pub fn hello(req: http.Request) -> http.Response {
    http.Response.text(200, "<p>${req.param(0) ?? ""}</p>").with_header("content-type", "text/html")
}
```

✅ `.element` and `.text` escape what they get:

```blood
pub fn hello(req: http.Request) -> http.Response {
    let page = html.Buffer.new()
    page.element("p", [], req.param(0) ?? "")
    http.Response.html(200, page.finish())
}
```

## cookie-flags

**Severity:** 🟠 High

`http.Cookie.format` hides a cookie from scripts, and keeps it off `http://`. With `false`, one bad script or one open network has the session.

❌ Every script on the page can read the session:

```blood
pub fn session_cookie(token: str) -> Option<str> {
    http.Cookie.format("session", token, http.CookieOptions { http_only: false })
}
```

✅ Leave it out, and it is `true`. A cookie that a page has to read, such as `theme` or a CSRF token, is fine:

```blood
pub fn session_cookie(token: str) -> Option<str> {
    http.Cookie.format("session", token, http.CookieOptions { same_site: .Strict })
}

pub fn theme_cookie(theme: str) -> Option<str> {
    http.Cookie.format("theme", theme, http.CookieOptions { http_only: false })
}
```

## plain-http

**Severity:** 🟠 High

Blood's HTTP client refuses `http://`. With `allow_http`, everyone on the way can read a request and change its answer.

❌ The client may go without encryption:

```blood
pub fn payments() -> http.ClientFetchConfig {
    http.ClientFetchConfig { allow_http: true }
}
```

✅ Keep the default. Your own computer is fine, where nobody is on the way. `allow_private_ips: true` is no excuse: such a client may call every public address too:

```blood
pub fn client_for(host: str) -> http.ClientFetchConfig {
    if host == "127.0.0.1" { return http.ClientFetchConfig { allow_http: true } }
    http.ClientFetchConfig {}
}
```

✅ A client that only calls services in your own network needs an exception that says so. Compare the host first:

```blood
pub fn client_inside(host: str) -> http.ClientFetchConfig {
    if host.ends_with(".svc.cluster.local") { return http.ClientFetchConfig { allow_http: true } }
    http.ClientFetchConfig {}
}
```

Where the code can't see the host, such as a service named `billing` in Compose, keep that client in a file of its own and allow the check there, with a comment that says why: `["--allow", "plain-http:src/internal_client.blood"]`.

## body-struct

**Severity:** 🟠 High

A caller sends any field that the struct has, also in a struct inside it. With `is_admin` in one, a caller makes themselves an admin.

❌ The body can set `is_admin`:

```blood
@derive(std.Json)
pub struct Member { name: str, is_admin: bool }

pub fn update(req: http.Request) -> Member fails { http.Answered } { req.json<Member>()? }
```

✅ The body has a struct of its own:

```blood
@derive(std.Json)
pub struct Profile { name: str, bio: str }

pub fn update(req: http.Request) -> Profile fails { http.Answered } { req.json<Profile>()? }
```

## error-text

**Severity:** 🟡 Medium

The text of a failure names your tables, files and addresses, and a stranger reads it.

❌ The caller gets the error of the database:

```blood
pub fn count() -> http.Response needs { sql.Db } {
    try { http.Response.ok("${sql"SELECT count(*) FROM users WHERE true".scalar<i64>()?}") } catch { e => http.Response.text(500, "$e") }
}
```

✅ The log gets the error, and the caller a number:

```blood
pub fn count() -> http.Response needs { sql.Db, std.sys.Stdio } {
    try { http.Response.ok("${sql"SELECT count(*) FROM users WHERE true".scalar<i64>()?}") } catch { e => {
        std.sys.Stdio.eprintln("count failed: $e")
        http.Response.status(500)
    } }
}
```

## stale-write

**Severity:** 🟠 High

Two requests at once read the same balance. Both see enough money, and the second write undoes the first.

A plain `sql.tx` doesn't help on PostgreSQL, where both transactions read the old balance. SQLite refuses the second one, so this check is silent there.

❌ The code does the sum:

```blood
pub fn spend(id: i64, amount: i64) -> bool needs { sql.Db } fails { sql.Error } {
    let cents = sql"SELECT cents FROM accounts WHERE id = $id".scalar<i64>()?
    if cents < amount { return false }
    let left = cents - amount
    sql"UPDATE accounts SET cents = $left WHERE id = $id".exec()? == 1
}
```

✅ The database does the sum and the check:

```blood
pub fn spend(id: i64, amount: i64) -> bool needs { sql.Db } fails { sql.Error } {
    sql"UPDATE accounts SET cents = cents - $amount WHERE id = $id AND cents >= $amount".exec()? == 1
}
```

✅ When the sum has to be in the code, take the strictest transaction, and try again when the database refuses it. `SELECT ... FOR UPDATE` in a `sql.tx` works too. Outside of one, its lock is gone before the write:

```blood
pub fn spend(id: i64, amount: i64) needs { sql.Db } fails { sql.Error } {
    sql.tx_with(.Exclusive, |mut tx: sql.Tx| -> () {
        let cents = tx.scalar<i64>(sql"SELECT cents FROM accounts WHERE id = $id")?
        let _ = tx.exec(sql"UPDATE accounts SET cents = ${cents - amount} WHERE id = $id")?
    })?
}
```

## weak-crypto

**Severity:** 🟠 High

Four ways to do cryptography that look right: a fast hash of a password, MD5 or SHA-1 as a proof, a nonce that is always the same, and a token from numbers with a seed.

❌ A graphics card tries billions of passwords a second against SHA-256:

```blood
pub fn hash_password(password: std.Redacted<str>) -> [u8; 32] {
    let bytes = std.bytes.of_str(password.expose())
    std.crypto.sha256(bytes.view_of())
}
```

❌ Two texts can share one MD5, and all six-digit codes hash in a second. The same goes for an `otp`, a `passcode` or a `reset_code`:

```blood
pub fn hash_login_code(otp: std.Redacted<str>) -> [u8; 16] {
    let bytes = std.bytes.of_str(otp.expose())
    std.crypto.md5(bytes.view_of())
}
```

❌ Two messages with one nonce give away what is in both:

```blood
pub fn seal(key: [u8], plain: [u8]) -> std.bytes.Bytes fails { std.crypto.AeadError } {
    let out = std.bytes.Bytes.new()
    std.crypto.aes_gcm_seal(key, [0u8; 12], [], plain, mut out)?
    out
}
```

❌ Whoever guesses the time has the token:

```blood
pub fn reset_token(now: u64) -> str {
    let rng = std.rand.seeded(now)
    "${rng.next()}"
}
```

✅ A slow hash, a new nonce for each message, and bytes that nobody can guess. SHA-1 is fine to look a password up in a list of leaked ones:

```blood
pub fn hash_password(password: std.Redacted<str>, salt: [u8]) -> Vec<u8> fails { std.crypto.Argon2Error } {
    let bytes = std.bytes.of_str(password.expose())
    std.crypto.argon2id(bytes.view_of(), salt, 19_456, 2, 1, 32)?
}

pub fn seal(key: [u8], plain: [u8]) -> std.bytes.Bytes needs { std.sys.Random } fails { std.crypto.AeadError, std.os.Errno } {
    let out = std.bytes.Bytes.new()
    let nonce = std.sys.Random.bytes(12)?
    std.crypto.aes_gcm_seal(key, nonce, [], plain, mut out)?
    out
}

pub fn reset_token() -> Vec<u8> needs { std.sys.Random } fails { std.os.Errno } { std.sys.Random.bytes(32)? }
```

## secret-in-code

**Severity:** 🔴 Critical

Everyone who can read the repository has the secret, and git keeps it after you delete it. With a default, a server that lost its setting signs sessions with a word that is in your code.

❌ The secret is in the code. An address with a password in it, `postgres://app:...@db/app`, is one too:

```blood
pub const JWT_SECRET: str = "8f3kQz71LmXw0RtY5vNc2Bd9HsJp4GaE"
```

❌ The setting has a default:

```blood
pub fn session_secret() -> str needs { std.sys.Env } { std.sys.Env.var("SESSION_SECRET") ?? "dev-secret" }
```

✅ Read it, and stop when it isn't there. A key that everyone may see, such as `public_key` or `sort_key`, is no secret:

```blood
pub fn session_secret() -> std.Redacted<str> needs { std.sys.Env } fails { std.NotFound } {
    let secret = std.sys.Env.var("SESSION_SECRET") ?? fail std.NotFound {}
    std.Redacted.new(move secret)
}
```

## token-expiry

**Severity:** 🟠 High

A token that was stolen once works for ever when it has no end, or when nobody asks for it.

❌ A token with no `exp` passes:

```blood
pub fn read(token: str, key: jwt.VerifyingKey, now: i64) -> jwt.Token needs { crypto.Crypto } fails { jwt.Error } {
    let checks = jwt.Validation.new(.HS256, now)
    checks.require_exp = false
    jwt.verify(token, key, checks)?
}
```

❌ The token says who, and not until when. The JSON that `jwt.sign_raw_payload` gets needs an `exp` too:

```blood
pub fn issue(user: str, key: jwt.SigningKey) -> str needs { crypto.Crypto } fails { jwt.Error } {
    jwt.sign(jwt.Header { alg: .HS256 }, jwt.Claims { sub: .Some(user.clone()) }, key)?
}
```

✅ It ends in 15 minutes:

```blood
pub fn issue(user: str, now: i64, key: jwt.SigningKey) -> str needs { crypto.Crypto } fails { jwt.Error } {
    let claims = jwt.Claims { sub: .Some(user.clone()), exp: .Some(now + 900) }
    jwt.sign(jwt.Header { alg: .HS256 }, claims, key)?
}
```

## fail-open

**Severity:** 🟠 High

When a call in the question fails, the answer is yes. Whoever can slow your database down is then an admin. `blood lint` reports the same in a `catch { _ => true }`, and not after `??`.

The kit runs the question twice: once where the call fails, and once where it works. It reports a yes that the failure made. A write after the answer, such as `UPDATE users SET seen = 1`, can fail as it likes.

❌ No answer means yes:

```blood
pub fn is_admin(id: i64) -> bool needs { sql.Db } {
    sql"SELECT is_admin FROM users WHERE id = $id".scalar<bool>() ?? true
}
```

❌ No answer means no ban. The same goes for `?? .None` before `ban is .None`, and for `?? false` before `!banned`:

```blood
pub fn can_post(id: i64) -> bool needs { sql.Db } {
    let bans = sql"SELECT count(*) FROM bans WHERE user_id = $id".scalar<i64>() ?? 0
    bans == 0
}
```

✅ No answer means no:

```blood
pub fn is_admin(id: i64) -> bool needs { sql.Db } {
    sql"SELECT is_admin FROM users WHERE id = $id".scalar<bool>() ?? false
}
```

✅ The failure leaves with a no. The `true` at the end stays, for whoever isn't banned:

```blood
pub fn can_post(id: i64) -> bool needs { sql.Db } {
    let is_banned = sql"SELECT is_banned FROM users WHERE id = $id".scalar<bool>() ?? return false
    if is_banned { return false }
    true
}
```

## dropped-check

**Severity:** 🟠 High

A check that nobody reads stops nobody. `blood lint` reports a dropped answer of a function that asks for no service (`unused_pure_result`). This check has the rest: a function with `needs` that says whether someone may do something, or that answers a request.

❌ The row goes, whoever asks:

```blood
priv fn is_admin(id: i64) -> bool needs { sql.Db } {
    sql"SELECT is_admin FROM users WHERE id = $id".scalar<bool>() ?? false
}

pub fn remove(id: i64, caller: i64) -> http.Response needs { sql.Db } fails { sql.Error } {
    is_admin(caller)
    let _ = sql"DELETE FROM users WHERE id = $id".exec()?
    http.Response.no_content()
}
```

✅ The answer decides:

```blood
priv fn is_admin(id: i64) -> bool needs { sql.Db } {
    sql"SELECT is_admin FROM users WHERE id = $id".scalar<bool>() ?? false
}

pub fn remove(id: i64, caller: i64) -> http.Response needs { sql.Db } fails { sql.Error } {
    if !is_admin(caller) { return http.Response.status(403) }
    let _ = sql"DELETE FROM users WHERE id = $id".exec()?
    http.Response.no_content()
}
```

## pattern-binding

**Severity:** 🟠 High

Since Blood `0.0.26` (`#7118`), `{ CONST }` shorthand in struct and variant patterns (`match`, `is`, `catch`, `let ... else`, `let assert`) always binds a new local variable named `CONST` instead of matching an in-scope constant, so the arm silently matches every value. Uppercase struct fields with no matching `const` in scope (such as `Vec2 { X, Y }`) stay silent.

❌ Binds a new local `CODE_OK` and matches every `Reply`:

```blood
pub const CODE_OK: u64 = 200

@derive(Copy)
pub struct Reply { pub CODE_OK: u64 }

pub fn is_ok(r: Reply) -> u64 {
    match r {
        Reply { CODE_OK } => CODE_OK
    }
}
```

✅ Write `{ CONST: CONST }` to match the constant:

```blood
pub const CODE_OK: u64 = 200

@derive(Copy)
pub struct Reply { pub CODE_OK: u64 }

pub fn is_ok(r: Reply) -> bool {
    match r {
        Reply { CODE_OK: CODE_OK } => true
        _ => false
    }
}
```

## secret-type

**Severity:** 🟠 High

A secret that is a `str` can land in a log, and `==` on it tells an attacker how many letters were right. `expose()` gives that text back, so a log line or an answer with it holds the secret again.

❌ Nothing protects the key:

```blood
pub struct Settings {
    pub url: str,
    pub api_key: str,
}
```

❌ Everyone who reads the log has the key:

```blood
pub fn connect(api_key: std.Redacted<str>) needs { std.Log } {
    std.Log.info("connecting", [.Str("api_key", api_key.expose())])
}
```

❌ The key is the whole answer:

```blood
pub fn show(api_key: std.Redacted<str>) -> http.Response { http.Response.ok("${api_key.expose()}") }
```

❌ `==` stops at the first letter that differs, and `expose()` gives it a text to compare. `into_inner()` does the same:

```blood
pub fn is_allowed(api_key: std.Redacted<str>, req: http.Request) -> bool {
    req.header("x-api-key") == .Some(api_key.expose().to_owned())
}
```

✅ `std.Redacted` prints `<REDACTED>`, and has no `==`. `eq_str` and `eq_bytes` take the same time for every guess. Two keys of your own, such as `old.api_key` and `new.api_key`, may be compared:

```blood
pub struct Settings {
    pub url: str,
    pub api_key: std.Redacted<str>,
}

pub fn is_allowed(settings: Settings, given: str) -> bool {
    settings.api_key.eq_str(given)
}

pub fn has_new_key(old: Settings, new: Settings) -> bool {
    !new.api_key.expose().is_empty() && old.api_key.expose() != new.api_key.expose()
}

pub fn connect(settings: Settings) needs { std.Log } { std.Log.info("connecting with ${settings.api_key}") }
```

## deadline-off

**Severity:** 🟠 High

The HTTP client gives up on an answer after a minute, or after 30 seconds with nothing new. `total_ms: 0` turns the first off, and one server that sends a byte now and then holds the task forever.

❌ It has no end:

```blood
pub fn timeout() -> http.ClientTimeout {
    http.ClientTimeout { connect_ms: 5_000, total_ms: 0 }
}
```

✅ Give it a limit. A stream, which has no end, has its own setting. An `idle_ms` beside the `0` says that you mean one:

```blood
pub fn timeout() -> http.ClientTimeout {
    http.ClientTimeout { connect_ms: 5_000, total_ms: 10_000 }
}

pub fn stream_timeout() -> http.ClientTimeout {
    http.ClientTimeout.streaming()
}

pub fn events_timeout() -> http.ClientTimeout {
    http.ClientTimeout { total_ms: 0, idle_ms: 90_000 }
}
```

## stop-signal

**Severity:** 🟡 Medium

Containers and service managers stop a program with `SIGTERM`. A program that waits for Ctrl-C only is cut off in the middle of its work.

❌ Only Ctrl-C:

```blood
pub fn stop() -> std.sys.SignalWatcher needs { std.sys.Signals } fails { std.sys.IoError } {
    std.sys.Signals.open([.Int])?
}
```

✅ Both:

```blood
pub fn stop() -> std.sys.SignalWatcher needs { std.sys.Signals } fails { std.sys.IoError } {
    std.sys.Signals.open([.Int, .Term])?
}
```

## metric-label

**Severity:** 🟡 Medium

A metric keeps one line of numbers for each value of a label. With a label for each user, that fills the memory.

❌ A line for each user:

```blood
pub fn requests() -> metrics.CounterVec fails { metrics.Error } {
    metrics.CounterVec.new(["route", "user_id"])?
}
```

✅ Labels with few values. The user goes in a log or a trace:

```blood
pub fn requests() -> metrics.CounterVec fails { metrics.Error } {
    metrics.CounterVec.new(["route", "status"])?
}
```

## toolchain-pin

**Severity:** ⚪ Low

Blood is young, and a release can delete the syntax that you use. Without a pin, each computer compiles with whatever it has.

❌ Any version of Blood:

```blood
Package {
    name: "shop"
    version: "0.1.0"
}
```

✅ `blood toolchain use 0.0.28` writes the line:

```blood
Package {
    name: "shop"
    version: "0.1.0"
    toolchain: "0.0.28"
}
```

## store-in-git

**Severity:** 🟡 Medium

`.blood/` holds results that later runs trust. One that comes from a pull request can hide an error. Blood `0.0.23` keeps them in your user's cache folder instead, so this is for a checkout that an older release or `--db .blood/...` wrote to.

❌ `git ls-files` shows the store:

```text
.blood/db/head
.blood/db/log
package.blood
shop.blood
```

✅ `.gitignore` has the line `.blood/`:

```text
.gitignore
package.blood
shop.blood
```

## Rules of `blood lint`

[decisions.yaml](decisions.yaml) has all 70, on or off, and why. Blood 0.0.28 has no page that explains them, only [their code](https://github.com/anomalyco/blood/tree/v0.0.28/compiler/lint).
