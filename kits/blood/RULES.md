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

❌ The query is in a constant:

```blood
const CLEAR: str = "DELETE FROM tasks"

pub fn clear() -> i64 needs { sql.Db } fails { sql.Error } { sql.exec(CLEAR, [])? }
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

✅ Leave the shell out, or give it the value beside the script:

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

## secret-type

**Severity:** 🟠 High

A secret that is a `str` can land in a log, and `==` on it tells an attacker how many letters were right.

❌ Nothing protects the key:

```blood
pub struct Settings {
    pub url: str,
    pub api_key: str,
}
```

✅ `std.Redacted` prints `<REDACTED>`, and has no `==`:

```blood
pub struct Settings {
    pub url: str,
    pub api_key: std.Redacted<str>,
}

pub fn is_allowed(settings: Settings, given: str) -> bool {
    settings.api_key.eq_str(given)
}
```

## deadline-off

**Severity:** 🟠 High

The HTTP client gives up on an answer after a minute. `total_ms: 0` turns that off, and one server that sends a byte now and then holds the task forever.

❌ It has no end:

```blood
pub fn timeout() -> http.ClientTimeout {
    http.ClientTimeout { connect_ms: 5_000, total_ms: 0 }
}
```

✅ Give it a limit. A stream, which has no end, has its own setting. With an `idle_ms` of your own it ends when nothing comes for that long:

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

✅ `blood toolchain use 0.0.19` writes the line:

```blood
Package {
    name: "shop"
    version: "0.1.0"
    toolchain: "0.0.19"
}
```

## store-in-git

**Severity:** 🟡 Medium

`.blood/` holds results that later runs trust. One that comes from a pull request can hide an error.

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

[decisions.yaml](decisions.yaml) has all 60, on or off, and why. Blood 0.0.19 has no page that explains them, only [their code](https://github.com/anomalyco/blood/tree/v0.0.19/compiler/lint).
