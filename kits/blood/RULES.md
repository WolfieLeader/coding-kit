# Blood rules

Each check of the kit: why it's there, what it reports, and what to write instead. [The rules of `blood lint`](#rules-of-blood-lint) are at the end.

`blood test` runs every example. `blood check` and `blood lint` accept the bad ones, so only this kit catches them.

## sql-all-rows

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

A value inside the text of a query becomes a part of the query. The name `' OR true --` then deletes every user.

❌ The name is pasted in:

```blood
pub fn remove(name: str) -> i64 needs { sql.Db } fails { sql.Error } {
    sql.exec("DELETE FROM users WHERE name = '$name'", [])?
}
```

✅ With `sql` before the text, the name is sent beside the query:

```blood
pub fn remove(name: str) -> i64 needs { sql.Db } fails { sql.Error } {
    sql"DELETE FROM users WHERE name = $name".exec()?
}
```

## sql-invalid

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

## shell-text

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

## secret-type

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

The HTTP client stops waiting after a while. `total_ms: 0` turns that off, and one server that never answers holds the task forever.

❌ It waits forever:

```blood
pub fn timeout() -> http.ClientTimeout {
    http.ClientTimeout { connect_ms: 5_000, total_ms: 0 }
}
```

✅ Give it a limit. An answer that has no end has its own setting:

```blood
pub fn timeout() -> http.ClientTimeout {
    http.ClientTimeout { connect_ms: 5_000, total_ms: 10_000 }
}

pub fn stream_timeout() -> http.ClientTimeout {
    http.ClientTimeout.streaming()
}
```

## stop-signal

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
