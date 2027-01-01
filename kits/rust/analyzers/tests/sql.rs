mod common;

use common::Folder;

/// The lines that get a report of this rule.
fn lines_of(path: &str, rule: &str, code: &str) -> Vec<usize> {
    let (_, out, err) = Folder::new(&[(path, code)]).run(&["--enable", rule]);
    assert!(err.is_empty(), "{err:?}: {code}");
    let marker = format!(": {rule}: ");
    out.iter()
        .filter(|line| line.contains(&marker))
        .map(|line| line.split(':').nth(1).unwrap().parse().unwrap())
        .collect()
}

fn lines(rule: &str, code: &str) -> Vec<usize> {
    lines_of("main.rs", rule, code)
}

/// The body starts on line 2.
fn in_function(parameters: &str, body: &str) -> String {
    format!("async fn f({parameters}) -> Result<(), Error> {{\n{body}\n}}\n")
}

fn check(rule: &str, cases: &[(&str, &[usize])]) {
    for (body, reported) in cases {
        let code = in_function("&self, a: A, b: B", body);
        assert_eq!(&lines(rule, &code), reported, "{body}");
    }
}

fn check_queries(rule: &str, queries: &[&str], reported: &[usize]) {
    for query in queries {
        let body = format!("sqlx::query(r#\"{query}\"#).bind(a).execute(&self.pool).await?;");
        let code = in_function("&self, a: A", &body);
        assert_eq!(lines(rule, &code), reported, "{query}");
    }
}

// select-columns

#[test]
fn reports_every_column() {
    let queries = [
        "SELECT * FROM users",
        "select * from users where id = $1",
        "SELECT DISTINCT * FROM users",
        "SELECT id, * FROM users",
        "SELECT u.* FROM users AS u",
        "SELECT app.users.* FROM app.users",
        "SELECT `u`.* FROM `users` `u`",
        "SELECT v.id, u.* FROM visits v LEFT JOIN users u ON u.id = v.user_id",
        "SELECT extract(year FROM u.created_at), u.* FROM users u",
        "SELECT (SELECT 1), * FROM users",
        "WITH old AS (SELECT id FROM visits) SELECT * FROM old JOIN users ON true",
        "WITH old AS (SELECT * FROM visits) SELECT * FROM old",
        "WITH old AS (DELETE FROM users WHERE a RETURNING *) INSERT INTO b SELECT * FROM old",
        "SELECT u.* FROM (SELECT * FROM users) u",
        "SELECT json_agg(u) FROM (SELECT * FROM users) u",
        "(SELECT * FROM users) UNION (SELECT * FROM guests)",
        "SELECT * FROM users LIMIT 10",
        "SELECT id FROM users UNION SELECT * FROM guests",
        "SELECT * FROM a, (SELECT id FROM b) c",
        "INSERT INTO users (name) VALUES ('it''s') RETURNING *",
        "UPDATE users u SET name = 'a' WHERE id = 1 RETURNING u.id, u.*",
        "/* all */ SELECT -- each\n * FROM users",
        "SET LOCAL a = 1; SELECT * FROM users",
    ];
    check_queries("select-columns", &queries, &[2]);
}

#[test]
fn passes_a_query_that_names_its_columns() {
    let queries = [
        "SELECT id, name FROM users",
        "SELECT count(*), count(DISTINCT u.id) FROM users u",
        "SELECT price * amount, 2 * 3 FROM orders",
        "SELECT id FROM users WHERE EXISTS (SELECT * FROM visits)",
        "SELECT id FROM users WHERE NOT EXISTS (SELECT v.* FROM visits v)",
        "WITH recent AS (SELECT id FROM users) SELECT * FROM recent r",
        "WITH recent (id) AS MATERIALIZED (SELECT id FROM users) SELECT * FROM recent",
        "SELECT * FROM (SELECT id FROM users) AS u",
        "SELECT u.id, l.* FROM users u CROSS JOIN LATERAL (SELECT id FROM visits) l",
        "SELECT * FROM unnest($1::int[]) AS id",
        "SELECT row_to_json(u.*) FROM users u",
        "SELECT count(*) FROM (SELECT * FROM users LIMIT 100)",
        "WITH old AS (SELECT * FROM visits) SELECT id FROM old",
        "WITH old AS (SELECT v.id, u.* FROM visits v JOIN users u ON true) SELECT old.name FROM old",
        "WITH old AS (DELETE FROM users WHERE a RETURNING *) SELECT count(*) FROM old",
        "SELECT id FROM (SELECT * FROM users) u",
        "SELECT u.id FROM (SELECT * FROM users) u",
        "SELECT id FROM users WHERE id IN (SELECT * FROM guests)",
        "SELECT * FROM (WITH a AS (SELECT id FROM users) SELECT * FROM a) b",
        "INSERT INTO b WITH a AS (SELECT id FROM users) SELECT * FROM a",
        "SELECT * FROM users LIMIT 0",
        "EXPLAIN SELECT * FROM users",
        "SELECT * FROM sqlite_master",
        "SELECT t.* FROM information_schema.tables t",
        "SELECT '*' FROM users -- SELECT * FROM users",
        "SELECT $tag$ SELECT * FROM users $tag$, $ FROM a",
        "CREATE VIEW all_users AS SELECT * FROM users",
        "SELECT 1; ",
        "SELECT *",
        "",
    ];
    check_queries("select-columns", &queries, &[]);
}

#[test]
fn finds_the_queries_of_a_function() {
    check(
        "select-columns",
        &[
            // The macros and the functions of each library.
            (
                "sqlx::query!(\"SELECT * FROM users\").fetch_all(p).await?;",
                &[2],
            ),
            (
                "sqlx::query_as!(User, \"SELECT * FROM users\").fetch_all(p);",
                &[2],
            ),
            (
                "sqlx::query_scalar!(\"SELECT * FROM users\").fetch_all(p);",
                &[2],
            ),
            (
                "query_as_unchecked!(User, \"SELECT * FROM users\").fetch(p);",
                &[2],
            ),
            (
                "sqlx::query_as::<_, User>(\"SELECT * FROM users\").fetch_all(p);",
                &[2],
            ),
            ("sqlx::raw_sql(\"SELECT * FROM users\").execute(p);", &[2]),
            (
                "diesel::sql_query(\"SELECT * FROM users\").load::<User>(c)?;",
                &[2],
            ),
            (
                "Statement::from_string(backend, \"SELECT * FROM users\");",
                &[2],
            ),
            ("client.query(\"SELECT * FROM users\", &[&a]).await?;", &[2]),
            (
                "c.prepare(\"SELECT * FROM users\")?.query_map([], read)?;",
                &[2],
            ),
            ("QueryBuilder::new(\"SELECT * FROM users\").build();", &[2]),
            (
                "let mut q = QueryBuilder::new(\"SELECT * FROM users\");\nq.push(\" WHERE a = \").push_bind(a);\nq.build().fetch_all(p);",
                &[2],
            ),
            // How a query is put together.
            (
                "sqlx::query(&format!(\"SELECT * FROM users WHERE id = {}\", b));",
                &[2],
            ),
            (
                "let t = \"users\";\nsqlx::query(&format!(\"SELECT * FROM {t}\"));",
                &[3],
            ),
            ("sqlx::query(&format!(\"SELECT * FROM {a}.users\"));", &[2]),
            // Nobody can name the columns of a table that the code gets.
            (
                "sqlx::query(&format!(\"SELECT * FROM {a} WHERE id = {}\", b));",
                &[],
            ),
            (
                "sqlx::query(&format!(\"SELECT t.* FROM main.{a} t\"));",
                &[],
            ),
            (
                "sqlx::query(&format!(\"SELECT {0} FROM {t}\", \"*\", t = \"users\"));",
                &[2],
            ),
            (
                "sqlx::query(&format!(\"SELECT '{{}}', * FROM users WHERE id = {:?}\", b));",
                &[2],
            ),
            (
                "sqlx::query(concat!(\"SELECT \", \"*\", \" FROM users LIMIT \", 5));",
                &[2],
            ),
            (
                "sqlx::query(&(\"SELECT * \".to_owned() + \"FROM users\" + a));",
                &[2],
            ),
            (
                "sqlx::query(AssertSqlSafe(String::from(\"SELECT * FROM users\")));",
                &[2],
            ),
            (
                "sqlx::query(if a { \"SELECT * FROM a\" } else { \"SELECT * FROM b\" });",
                &[2, 2],
            ),
            (
                "sqlx::query(match a { A => \"SELECT * FROM a\", _ => { \"SELECT id FROM b\" } });",
                &[2],
            ),
            // Through a name, and where its text is.
            (
                "let columns = \"*\";\nsqlx::query(&format!(\"SELECT {columns} FROM users\"));",
                &[3],
            ),
            (
                "let q = \"SELECT * FROM users\";\nlet q = sqlx::query(q);\nq.fetch_all(p).await?;",
                &[2],
            ),
            (
                "let mut q = \"SELECT * FROM users\";\nq = \"SELECT id FROM users\";\nsqlx::query(q);",
                &[2],
            ),
            // What other code runs.
            ("return Ok(\"SELECT * FROM users\");", &[]),
            ("return \"SELECT * FROM users\";", &[2]),
            ("\"SELECT * FROM users\"", &[2]),
            ("run_query(a, \"SELECT * FROM users\");", &[2]),
            // Not a query.
            ("return \"Select * from the menu\";", &[]),
            ("println!(\"SELECT * FROM users\");", &[]),
            (
                "client.execute(\"INSERT INTO a VALUES ($1)\", &[&\"SELECT * FROM users\"]);",
                &[],
            ),
            (
                "sqlx::query(\"INSERT INTO a VALUES ($1)\").bind(\"SELECT * FROM users\");",
                &[],
            ),
            ("run_query(a, \"Select * from users\");", &[]),
            (
                "sqlx::query(a[0]); sqlx::query(5); sqlx::query(g(a)); sqlx::query!();",
                &[],
            ),
            (
                "sqlx::query(&vec![1]); sqlx::query(OTHER); sqlx::query(a.trim_all());",
                &[],
            ),
            (
                "sqlx::query(&format!(\"SELECT {} FROM users\")); (self.g)(a);",
                &[],
            ),
        ],
    );
}

#[test]
fn finds_a_query_with_a_name_where_it_is_written() {
    let code = "const LIST: &str = \"SELECT * FROM users\";\nstatic SELF: &str = SELF;\n\
                struct Users;\nimpl Users {\n    const ONE: &str = \"SELECT * FROM users LIMIT 1\";\n\
                fn f(&self) { sqlx::query(LIST); sqlx::query(Self::ONE); sqlx::query(SELF); }\n}\n";
    assert_eq!(lines("select-columns", code), [1, 5]);
    // Another file may run it.
    let alone = "pub const LIST: &str = \"SELECT * FROM users\";\n";
    assert_eq!(lines("select-columns", alone), [1]);
}

#[test]
fn leaves_tests_and_migrations_alone() {
    let body = "sqlx::query(\"SELECT * FROM users\").execute(pool);\n\
                sqlx::query(\"DELETE FROM users\").execute(pool);\n\
                sqlx::query(\"SET app.a = 1\").execute(pool);\n\
                diesel::delete(users::table).execute(pool);";
    let code = in_function("a: A", body);
    for path in ["tests/users.rs", "migration/src/m1.rs", "src/seed_users.rs"] {
        assert!(
            Folder::new(&[(path, &code)]).run(&[]).1.is_empty(),
            "{path}"
        );
    }
    let inside = format!(
        "#[test]\n{code}\n#[cfg(test)]\nmod tests {{\nconst Q: &str = \"SELECT * FROM a\";\n{code}}}\n"
    );
    assert!(Folder::new(&[("main.rs", &inside)]).run(&[]).1.is_empty());
}

// write-needs-where

#[test]
fn reports_a_write_of_every_row() {
    let queries = [
        "DELETE FROM users",
        "delete from app.users",
        "DELETE FROM ONLY users AS u",
        "DELETE FROM users USING teams",
        "DELETE FROM users RETURNING id",
        "UPDATE users SET active = false",
        "UPDATE users u SET name = (SELECT name FROM teams WHERE id = u.team)",
        "UPDATE users SET name = $1, age = ?",
        "UPDATE users SET name = 'WHERE id = 1' -- WHERE id = 1",
        "WITH old AS (DELETE FROM users RETURNING id) SELECT id FROM old WHERE id > 1",
        "BEGIN; DELETE FROM users; COMMIT",
        "UPDATE OR IGNORE users SET name = 'a'",
        "DELETE FROM `app`.`order_items`",
        // No name of a table says that it holds one row.
        "DELETE FROM user",
        "DELETE FROM person",
        "DELETE FROM people",
        "DELETE FROM business",
        "DELETE FROM address",
        "DELETE FROM audit_log",
        "UPDATE status SET active = false",
        "UPDATE app.local_site SET users = $1",
        "UPDATE site_settings SET theme = 'a'",
    ];
    check_queries("write-needs-where", &queries, &[2]);
}

#[test]
fn passes_a_write_that_says_which_rows() {
    let queries = [
        "DELETE FROM users WHERE id = $1",
        "UPDATE users SET active = false WHERE true",
        "UPDATE users SET a = 1 FROM teams WHERE teams.id = users.team",
        "DELETE FROM logs LIMIT 1000",
        "WITH old AS (DELETE FROM users WHERE a RETURNING id) SELECT id FROM old",
        "INSERT INTO a (b) VALUES (1) ON CONFLICT (b) DO UPDATE SET b = 2",
        "INSERT INTO a (b) VALUES (1) ON DUPLICATE KEY UPDATE b = 2",
        "SELECT id FROM users FOR UPDATE",
        "ALTER TABLE a ADD FOREIGN KEY (b) REFERENCES c ON UPDATE SET NULL ON DELETE CASCADE",
        "MERGE INTO a USING b ON a.id = b.id WHEN MATCHED THEN UPDATE SET c = 1",
        "CREATE TRIGGER t AFTER INSERT ON a BEGIN UPDATE b SET c = 1; END",
        "UPDATE a JOIN b ON a.id = b.id SET a.c = 1",
        "DO $body$ DELETE FROM users $body$",
        "TRUNCATE users",
    ];
    check_queries("write-needs-where", &queries, &[]);
}

#[test]
fn follows_the_text_of_a_write() {
    check(
        "write-needs-where",
        &[
            ("sqlx::query(&format!(\"DELETE FROM {a}\"));", &[2]),
            ("sqlx::query(&format!(\"DELETE FROM {a}.{b}\"));", &[2]),
            ("sqlx::query(&format!(\"DELETE FROM {a} {b}\"));", &[]),
            ("sqlx::query(&format!(\"UPDATE users SET a = {a}\"));", &[2]),
            ("sqlx::query(&format!(\"UPDATE users SET {a}\"));", &[]),
            (
                "let mut q = String::from(\"DELETE FROM users\");\nq.push_str(\" WHERE id = 1\");\nsqlx::query(&q);",
                &[],
            ),
            (
                "let mut q = String::from(\"DELETE FROM users\");\nq += a;\nsqlx::query(&q);",
                &[],
            ),
            (
                "let mut q = String::from(\"DELETE FROM users\");\nif a { q.push_str(\" WHERE a\"); }\nsqlx::query(&q);",
                &[2],
            ),
            (
                "let mut q = String::from(\"DELETE FROM users\");\nif a { q += \" WHERE a\"; } else { q += \" WHERE b\"; }\nsqlx::query(&q);",
                &[],
            ),
            (
                "let mut q = String::from(\"DELETE FROM users\");\nif a { q += \" WHERE a\"; } else { return Ok(()); }\nsqlx::query(&q);",
                &[],
            ),
            (
                "let mut q = String::from(\"DELETE FROM users\");\nmatch a { A => q += \" WHERE a\", _ => bail!(\"no\") }\nsqlx::query(&q);",
                &[],
            ),
            (
                "let mut q = String::from(\"DELETE FROM users\");\nmatch a { A => q += \" WHERE a\", _ => {} }\nsqlx::query(&q);",
                &[2],
            ),
            (
                "if a.is_none() { return Ok(()); }\nlet mut q = String::from(\"DELETE FROM users\");\nif let Some(a) = a { q += \" WHERE a\"; }\nsqlx::query(&q);",
                &[],
            ),
            (
                "let Some(c) = a else { return Ok(()) };\nlet mut q = String::from(\"DELETE FROM users\");\nif a { q += \" WHERE a\"; }\nsqlx::query(&q);",
                &[],
            ),
            (
                "let mut q = String::from(\"DELETE FROM users\");\nfor c in a { q += c; }\nsqlx::query(&q);",
                &[2],
            ),
            (
                "let mut q = String::from(\"DELETE FROM users\");\nwhile a { q += b; }\nsqlx::query(&q);",
                &[2],
            ),
            (
                "let mut q = String::from(\"DELETE FROM users\");\nwrite!(q, \" WHERE id = {a}\")?;\nsqlx::query(&q);",
                &[],
            ),
            (
                "let mut q = String::from(\"DELETE FROM users\");\nadd_filters(&mut q, a);\nsqlx::query(&q);",
                &[],
            ),
            (
                "let mut q = \"DELETE FROM users\".to_string();\nq = format!(\"{q} WHERE a\");\nsqlx::query(&q);",
                &[],
            ),
            (
                "let mut q = QueryBuilder::new(\"DELETE FROM users\");\nq.push(\" WHERE a = \").push_bind(a);\nq.build().execute(p);",
                &[],
            ),
            (
                "let mut q = QueryBuilder::new(\"DELETE FROM users\");\nif a { q.push(\" WHERE a = \").push_bind(a); }\nq.build().execute(p);",
                &[2],
            ),
            (
                "let mut q = QueryBuilder::new(\"DELETE FROM users\");\nq.push_values(a, b);\nq.build().execute(p);",
                &[],
            ),
            (
                "let mut q = String::from(\"DELETE FROM users\");\nif a { panic!(\"no\") }\nq += \" WHERE a\";\nreturn q;",
                &[],
            ),
        ],
    );
}

#[test]
fn follows_a_write_of_a_library() {
    check(
        "write-needs-where",
        &[
            // SeaORM.
            ("User::delete_many().exec(&self.db).await?;", &[2]),
            (
                "user::Entity::update_many().col_expr(a, b).exec(&self.db).await?;",
                &[2],
            ),
            (
                "User::delete_many().filter(user::Column::Id.eq(a)).exec(&self.db).await?;",
                &[],
            ),
            (
                "User::delete_many().filter(Condition::all()).exec(&self.db).await?;",
                &[2],
            ),
            (
                "User::delete_many().filter(Condition::all().add_option(a)).exec(&self.db).await?;",
                &[2],
            ),
            (
                "User::delete_many().filter(Condition::all().add(a)).exec(&self.db).await?;",
                &[],
            ),
            (
                "let mut c = Condition::any();\nif a { c = c.add(a); }\nUser::delete_many().filter(c).exec(d).await?;",
                &[4],
            ),
            (
                "let mut c = Condition::any();\nc = c.add(a);\nUser::delete_many().filter(c).exec(d).await?;",
                &[],
            ),
            (
                "let mut c = Condition::any();\nif a { c = c.add(a); }\nif c.is_empty() { return Ok(()); }\nUser::delete_many().filter(c).exec(d).await?;",
                &[],
            ),
            (
                "let q = User::delete_many();\nq.exec(&self.db).await?;",
                &[2],
            ),
            (
                "let mut q = User::delete_many();\nif a { q = q.filter(a); }\nq.exec(&self.db).await?;",
                &[2],
            ),
            (
                "let mut q = User::delete_many();\nq = q.filter(a);\nq.exec(&self.db).await?;",
                &[],
            ),
            (
                "let q = User::delete_many();\nq.filter(a).exec(&self.db).await?;",
                &[],
            ),
            ("return User::delete_many();", &[]),
            (
                "Post::delete_many().belongs_to(&user).exec(&self.db).await?;",
                &[],
            ),
            // Diesel.
            ("diesel::delete(users::table).execute(c)?;", &[2]),
            ("update(users::table).set(a.eq(b)).get_results(c)?;", &[2]),
            (
                "diesel::delete(users::table.filter(id.eq(a))).execute(c)?;",
                &[],
            ),
            (
                "diesel::update(users::table.find(a)).set(b).execute(c)?;",
                &[],
            ),
            (
                "diesel::delete(users::table).filter(id.eq(a)).execute(c)?;",
                &[],
            ),
            ("diesel::update(&user).set(b).execute(c)?;", &[]),
            ("diesel::delete(user::table).execute(c)?;", &[2]),
            ("diesel::update(status::table).set(b).execute(c)?;", &[2]),
            (
                "a.b().execute(c)?; a[0].execute(c)?; remove(users::table).execute(c)?;",
                &[],
            ),
        ],
    );
}

#[test]
fn passes_a_function_whose_name_says_every_row() {
    for (name, parameters, reported) in [
        ("delete_all", "&self", &[][..]),
        ("clear_all", "tx: &mut Transaction<'_, Sqlite>", &[]),
        ("update_all_revisions", "&self, conn: &DbConn", &[]),
        // Its name says all, and it gets something that can say which.
        ("delete_all", "conn: &mut PgConnection, team: i64", &[2, 3]),
        // "Clear" can mean some rows, and then the WHERE is what somebody forgot.
        ("clear_expired_sessions", "conn: &mut PgConnection", &[2, 3]),
        ("clear", "conn: &mut PgConnection", &[2, 3]),
        ("remove", "conn: &mut PgConnection", &[2, 3]),
        ("truncate_events", "conn: &mut PgConnection", &[]),
        ("purge_cache", "tx: &mut Transaction<'_, Sqlite>", &[]),
        ("wipe_index", "&self", &[]),
        // "empty" can describe a field condition (e.g. handle_empty_name), not wiping the table.
        ("handle_empty_name", "conn: &mut PgConnection", &[2, 3]),
        ("empty_queue", "conn: &mut PgConnection", &[2, 3]),
    ] {
        let code = format!(
            "async fn {name}({parameters}) {{\nsqlx::query(\"DELETE FROM users\").execute(c);\n\
             diesel::delete(users::table).execute(c);\n}}\n"
        );
        assert_eq!(
            lines("write-needs-where", &code),
            reported,
            "{name}({parameters})"
        );
    }
}

#[test]
fn write_needs_where_precision_regressions() {
    // Exact `schema_setup` directory is skipped like schema_setup.rs.
    let setup =
        "fn apply(conn: &mut PgConnection) { diesel::update(meta::table).set(x).execute(conn); }\n";
    assert_eq!(
        lines_of(
            "crates/db/src/schema_setup/mod.rs",
            "write-needs-where",
            setup
        ),
        []
    );
    // Unrelated `*setup*` feature folders (e.g. account_setup) MUST NOT bypass SQL checks.
    assert_eq!(
        lines_of(
            "src/account_setup/handler.rs",
            "write-needs-where",
            "fn apply(conn: &mut PgConnection) { sqlx::query(\"DELETE FROM users\").execute(conn); }\n"
        ),
        [1]
    );
    // Temporary-schema scratch table write.
    assert_eq!(
        lines(
            "write-needs-where",
            "async fn highlight(conn: &mut SqliteConn) {\n\
             sqlx::query(\"DELETE FROM temp.highlights\").execute(&mut *conn).await;\n\
             sqlx::query(\"DELETE FROM pg_temp.scratch\").execute(&mut *conn).await;\n}\n"
        ),
        []
    );
    // Forgotten WHERE before an INSERT (e.g. save_user) MUST still report.
    assert_eq!(
        lines(
            "write-needs-where",
            "async fn save_user(pool: &PgPool, user: &User) {\n\
             sqlx::query(\"DELETE FROM users\").execute(pool).await;\n\
             sqlx::query(\"INSERT INTO users (id) VALUES ($1)\").bind(user.id).execute(pool).await;\n}\n"
        ),
        [2]
    );
    // take_user selecting by id then unguarded DELETE MUST still report.
    assert_eq!(
        lines(
            "write-needs-where",
            "async fn take_user(pool: &PgPool, id: i64) {\n\
             sqlx::query(\"SELECT id FROM users WHERE id = $1\").bind(id).fetch_one(pool).await;\n\
             sqlx::query(\"DELETE FROM users\").execute(pool).await;\n}\n"
        ),
        [3]
    );
    // debug_assert_eq!(updated, 1) (compiled out in release) MUST NOT silence an unfiltered UPDATE.
    assert_eq!(
        lines(
            "write-needs-where",
            "fn update_singleton(conn: &mut PgConnection, val: &str) {\n\
             let updated = diesel::update(settings::table).set(settings::val.eq(val)).execute(conn);\n\
             debug_assert_eq!(updated, 1);\n}\n"
        ),
        [2]
    );
    // Post-hoc assert_eq!(updated, 1) also runs after mutating every row and MUST still report.
    assert_eq!(
        lines(
            "write-needs-where",
            "fn update_singleton(conn: &mut PgConnection, val: &str) {\n\
             let updated = diesel::update(settings::table).set(settings::val.eq(val)).execute(conn);\n\
             assert_eq!(updated, 1);\n}\n"
        ),
        [2]
    );
}

// transaction-handle

#[test]
fn reads_a_transaction() {
    check(
        "transaction-handle",
        &[
            // Each way to take the outer handle.
            (
                "let mut tx = pool.begin().await?;\nq.execute(&pool).await?;\ntx.commit().await?;",
                &[3],
            ),
            (
                "let mut tx = self.pool.begin().await?;\nq.execute(&self.pool).await?;\ntx.commit().await?;",
                &[3],
            ),
            (
                "let mut tx = pool.begin().await?;\nlet mut c = pool.acquire().await?;",
                &[3],
            ),
            (
                "let mut tx = pool.begin().await?;\nlet mut more = pool.begin().await?;",
                &[3],
            ),
            (
                "let mut tx = pool.begin().await?;\nadd(&pool, a).await?;",
                &[3],
            ),
            (
                "let mut tx = pool.begin().await?;\nadd(&self.db, a).await?;",
                &[3],
            ),
            (
                "let mut tx = pool.begin().await?;\nlet p = pool.clone();\nq.execute(&p).await?;",
                &[4],
            ),
            (
                "let p = Arc::clone(&pool);\nlet mut tx = pool.begin().await?;\nq.execute(&p).await?;",
                &[4],
            ),
            (
                "let mut tx = store.begin().await?;\nstore.execute(a).await?;\ntx.commit().await?;",
                &[3],
            ),
            (
                "let mut t = pool.begin().await?;\nq.execute(&pool).await?;\nt.commit().await?;",
                &[3],
            ),
            (
                "let mut tx = begin_tx(&store).await?;\nstore.query(a).await?;\ntx.commit().await?;",
                &[3],
            ),
            (
                "let mut tx = self.in_tx().await?;\nq.execute(&pool).await?;",
                &[3],
            ),
            (
                "let mut tx = pool.begin().await?;\nif a { tx.rollback().await?; return Ok(()); }\nq.execute(&pool).await?;",
                &[4],
            ),
            (
                "let mut c = pool.acquire().await?;\nlet mut tx = pool.begin().await?;\nq.execute(&mut *c).await?;",
                &[4],
            ),
            (
                "pool.transaction(|tx| async move { q.execute(&pool).await }).await?;",
                &[2],
            ),
            (
                "db.transaction::<_, (), E>(|t| Box::pin(async move { User::find().all(&db); a.insert(t).await })).await?;",
                &[2],
            ),
            (
                "db.transaction(|txn| Box::pin(async move { add(db).await })).await?;",
                &[2],
            ),
            (
                "with_retries(&pool, async |tx| { q.execute(&mut **tx).await?; q.execute(&pool).await }).await?;",
                &[2],
            ),
            // What runs in the transaction.
            (
                "let mut tx = pool.begin().await?;\nq.execute(&mut *tx).await?;\ntx.commit().await?;\nq.execute(&pool).await?;",
                &[],
            ),
            (
                "let mut tx = pool.begin().await?;\nadd(&pool, &mut tx).await?;",
                &[],
            ),
            (
                "let mut tx = pool.begin().await?;\nfinish(tx).await?;\nq.execute(&pool).await?;",
                &[],
            ),
            (
                "let mut tx = pool.begin().await?;\nsettled!(tx, a)?;\nq.execute(&pool).await?;",
                &[],
            ),
            (
                "let mut tx = pool.begin().await?;\nprintln!(\"{:?}\", tx);\nq.execute(&pool).await?;",
                &[4],
            ),
            (
                "let mut tx = pool.begin().await?;\ndrop(tx);\nq.execute(&pool).await?;",
                &[],
            ),
            (
                "{\nlet mut tx = pool.begin().await?;\ntx.commit().await?;\n}\nq.execute(&pool).await?;",
                &[],
            ),
            (
                "let mut tx = pool.begin().await?;\nif a { tx.rollback().await?; q.execute(&pool).await?; return Ok(()); }",
                &[],
            ),
            (
                "let mut tx = conn.begin().await?;\nq.execute(&mut *conn).await?;",
                &[],
            ),
            (
                "let mut tx = pool.begin().await?;\nlet c = tx.acquire().await?;\nq.execute(&mut *c).await?;",
                &[],
            ),
            (
                "conn.transaction(|conn| { q.execute(conn)?; add(conn) })?;",
                &[],
            ),
            (
                "let mut tx = pool.begin().await?;\nq.execute(a).await?;",
                &[],
            ),
            // Another value of the call, or no transaction.
            (
                "let (mut conn, deadline) = begin_tx(&db).await?;\nq.execute(&db).await?;",
                &[],
            ),
            (
                "let tx = client.transaction(hash).await?;\nq.execute(&pool).await?;",
                &[],
            ),
            ("let begun = begin_tx(&db).await;\nadd(&db).await?;", &[]),
            // What runs nothing, or later.
            (
                "let mut tx = pool.begin().await?;\ninfo!(\"{}\", pool.size());\nlet s = Store::new(pool.clone());",
                &[],
            ),
            (
                "let mut tx = pool.begin().await?;\ntokio::spawn(add(pool.clone()));\ntokio::spawn(async move { q.execute(&pool).await });",
                &[],
            ),
            (
                "let mut tx = pool.begin().await?;\ntokio::join!(add(&pool), g());",
                &[],
            ),
        ],
    );
}

#[test]
fn reads_a_function_that_gets_the_transaction() {
    for (parameters, body, reported) in [
        (
            "&self, tx: &mut Transaction<'_, Postgres>",
            "q.execute(&mut **tx).await?;\nq.execute(&self.pool).await?;",
            &[3][..],
        ),
        // The caller chose this one.
        (
            "tx: &mut Transaction<'_, Postgres>, pool: &PgPool",
            "q.execute(&mut **tx).await?;\nq.execute(pool).await?;",
            &[],
        ),
        // A payment is a transaction too.
        (
            "&self, transaction: &Transaction",
            "q.execute(&self.pool).await?;",
            &[],
        ),
        // The type says more than the name, and one that says nothing can be a transaction.
        (
            "db: &mut PgConnection",
            "let mut tx = db.begin().await?;\nq.execute(&mut *db).await?;",
            &[],
        ),
        (
            "store: &PgPool",
            "let mut tx = store.begin().await?;\nadd(store).await?;",
            &[3],
        ),
        (
            "db: impl PgExecutor<'_>",
            "let mut tx = pool.begin().await?;\nq.execute(db).await?;",
            &[],
        ),
        (
            "a: DatabaseConnection",
            "let txn = a.begin().await?;\nuser.insert(&a).await?;",
            &[3],
        ),
    ] {
        let code = in_function(parameters, body);
        assert_eq!(
            lines("transaction-handle", &code),
            reported,
            "{parameters}: {body}"
        );
    }
    let code = "struct Store { inner: PgPool }\nimpl Store { async fn f(&self) {\n\
                let mut tx = self.begin().await?;\nq.execute(&self.inner).await?;\n} }\n";
    assert_eq!(lines("transaction-handle", code), [4]);
}

// stale-write

const READ: &str = "let row = sqlx::query!(\"SELECT id, balance FROM accounts WHERE id = $1\", a).fetch_one(&mut *c).await?;\n";
const WRITE: &str = "UPDATE accounts SET balance = $1 WHERE id = $2";

#[test]
fn reports_a_number_that_was_read() {
    for value in [
        "row.balance - b",
        "row.balance + b",
        "(row.balance as i64) - b",
        "(row.balance - b) as i32",
        "row.balance.unwrap_or(0) - b",
        "row.balance.checked_sub(b).ok_or(Error::Low)?",
        "row.balance.saturating_sub(b)",
        "(row.balance - b).max(0)",
        "std::cmp::max(0, row.balance - b)",
        "i64::from(row.balance) - b - 1",
        "if b { row.balance - b } else { 0 }",
        "row.get::<i64, _>(\"balance\") - b",
        "row.get::<i64, _>(1) - b",
        "row.1 - b",
    ] {
        for write in [
            format!("sqlx::query!(\"{WRITE}\", {value}, a).execute(&mut *c).await?;"),
            format!("sqlx::query(\"{WRITE}\").bind({value}).bind(a).execute(&mut *c).await?;"),
            format!("client.execute(\"{WRITE}\", &[&({value}), &a]).await?;"),
            format!("c.execute(\"UPDATE accounts SET x = ?, balance = ?\", params![1, {value}])?;"),
            format!("c.execute(\"UPDATE accounts SET x = ?, balance = ?\", (1, {value}))?;"),
            format!(
                "c.execute(\"UPDATE accounts SET balance = ?2 WHERE id = ?1\", (a, {value}))?;"
            ),
            format!("c.execute(&format!(\"UPDATE accounts SET balance = {{}}\", {value}), [])?;"),
            format!("let left = {value}; sqlx::query!(\"{WRITE}\", left, a).execute(c).await?;"),
        ] {
            let code = in_function("&self, a: A, b: B", &format!("{READ}{write}"));
            assert_eq!(lines("stale-write", &code), [3], "{write}");
        }
    }
}

#[test]
fn knows_what_was_read() {
    for read in [
        "let n: i64 = sqlx::query_scalar(\"SELECT balance FROM accounts\").fetch_one(&mut *c).await?;",
        "let n = c.query_row(\"SELECT balance FROM accounts\", [], |r| r.get(0))?;",
        "let (n, m) = sqlx::query_as(\"SELECT balance, id FROM accounts\").fetch_one(c).await?;",
        "let r = client.query_one(\"SELECT * FROM accounts\", &[]).await?; let n: i64 = r.get(\"balance\");",
        "let r = client.query(\"SELECT balance FROM accounts\", &[]).await?; let n = r[0].get(0);",
        "let Account { balance: n, .. } = sqlx::query_as!(Account, \"SELECT balance FROM accounts\").fetch_one(c).await?;",
        "let q = sqlx::query_scalar(\"SELECT balance FROM accounts\"); let n = q.fetch_one(c).await?;",
        "let r = client.query_one(\"SELECT balance FROM accounts\", &[]).await?; let n = r.balance;",
    ] {
        let write =
            format!("sqlx::query(\"{WRITE}\").bind(n - b).bind(a).execute(&mut *c).await?;");
        let code = in_function("a: A, b: B", &format!("{read}\n{write}"));
        assert_eq!(lines("stale-write", &code), [3], "{read}");
        let write = format!("n -= b;\nsqlx::query(\"{WRITE}\").bind(n).bind(a).execute(c).await?;");
        let code = in_function("a: A, b: B", &format!("{read}\n{write}"));
        assert_eq!(lines("stale-write", &code), [4], "{read}");
    }
}

#[test]
fn passes_a_write_that_loses_nothing() {
    let write = format!("sqlx::query!(\"{WRITE}\", row.balance - b, a).execute(&mut *c).await?;");
    for body in [
        // The database counts, or somebody waits.
        "sqlx::query!(\"UPDATE accounts SET balance = balance - $1\", row.balance - b).execute(c);",
        &format!("sqlx::query(\"SELECT 1 FROM accounts FOR UPDATE\").execute(&mut *c);\n{write}"),
        &format!("sqlx::query(\"SELECT 1 FROM a FOR NO KEY UPDATE\").execute(&mut *c);\n{write}"),
        &format!("sqlx::query(\"SELECT pg_advisory_xact_lock(1)\").execute(&mut *c);\n{write}"),
        &format!(
            "sqlx::query(\"SET TRANSACTION ISOLATION LEVEL SERIALIZABLE\").execute(c);\n{write}"
        ),
        &format!("c.execute(\"BEGIN IMMEDIATE\", []);\n{write}"),
        &format!("let held = self.lock.lock().await;\n{write}"),
        &format!("lock_account(a).await?;\n{write}"),
        &format!("accounts.for_update().load(c)?;\n{write}"),
        &format!("c.begin_with(IsolationLevel::Serializable).await?;\n{write}"),
        // The WHERE compares.
        &format!(
            "sqlx::query!(\"{WRITE} AND balance = $3\", row.balance - b, a, row.balance).execute(c);"
        ),
        &format!(
            "sqlx::query!(\"{WRITE} AND updated_at = $3\", row.balance - b, a, d).execute(c);"
        ),
        &format!(
            "sqlx::query!(\"{WRITE} AND lease_until > $3\", row.balance - b, a, d).execute(c);"
        ),
        // Nothing is counted.
        &format!("sqlx::query!(\"{WRITE}\", row.balance, a).execute(c);"),
        &format!("sqlx::query!(\"{WRITE}\", b - 1, a).execute(c);"),
        &format!("sqlx::query!(\"{WRITE}\", row.other - 1, a).execute(c);"),
        &format!("sqlx::query!(\"{WRITE}\", row.balance * 2, a).execute(c);"),
        &format!("sqlx::query!(\"{WRITE}\", row.balance + \"/\", a).execute(c);"),
        &format!("sqlx::query!(\"{WRITE}\", row.balance + format!(\"a\"), a).execute(c);"),
        &format!("sqlx::query!(\"{WRITE}\", row.balance + Duration::days(1), a).execute(c);"),
        &format!("sqlx::query!(\"{WRITE}\", request.balance - 1, a).execute(c);"),
        &format!("sqlx::query!(\"{WRITE}\", self.other(row) - 1, a).execute(c);"),
        &format!("sqlx::query!(\"{WRITE}\", !a, a[0]).execute(c);"),
        &format!("sqlx::query!(\"{WRITE}\").execute(c);"),
        "sqlx::query!(\"UPDATE accounts SET version = $1\", row.version + 1).execute(c);",
        "sqlx::query!(\"UPDATE accounts SET balance\", row.balance + 1).execute(c);",
        "sqlx::query!(\"DELETE FROM accounts WHERE balance = $1\", row.balance + 1).execute(c);",
    ] {
        let code = in_function("&self, a: A, b: B", &format!("{READ}{body}"));
        assert_eq!(lines("stale-write", &code), [0; 0], "{body}");
    }
}

#[test]
fn a_lock_on_a_pool_is_gone_before_the_next_query() {
    let body = format!(
        "let n: i64 = sqlx::query_scalar(\"SELECT balance FROM accounts FOR UPDATE\").fetch_one(&pool).await?;\n\
         sqlx::query(\"{WRITE}\").bind(n - b).bind(a).execute(&pool).await?;"
    );
    assert_eq!(lines("stale-write", &in_function("b: B", &body)), [3]);
}

// pooled-session

#[test]
fn reports_what_stays_on_a_connection() {
    let queries = [
        "SET app.tenant = 'a'",
        "set search_path to app",
        "SET SESSION statement_timeout = 0",
        "SET ROLE admin",
        "SET TIME ZONE 'UTC'",
        "/* who */ SET -- the tenant\n app.tenant = 'a'; SELECT 1",
        "SELECT set_config('app.tenant', $1, false)",
        "SELECT set_config('app.tenant', concat('a', $1), 'f')",
        "SELECT pg_advisory_lock(hashtext($1))",
        "SELECT pg_try_advisory_lock_shared(1)",
        "SELECT pg_advisory_unlock_all()",
        "LISTEN orders",
        "UNLISTEN *",
        "DISCARD ALL",
        "DEALLOCATE ALL",
        "PREPARE recent (int) AS SELECT id FROM users WHERE id > $1",
        "CREATE TEMP TABLE found (id int)",
        "create temporary table if not exists found as select id from users",
        "CREATE TEMP TABLE found (id int) ON COMMIT DELETE ROWS",
    ];
    check_queries("pooled-session", &queries, &[2]);
}

#[test]
fn passes_what_ends_with_the_transaction() {
    let queries = [
        "SET LOCAL app.tenant = 'a'",
        "SET TRANSACTION ISOLATION LEVEL SERIALIZABLE",
        "SET CONSTRAINTS ALL DEFERRED",
        "SET GLOBAL max_connections = 100",
        "SET @total = 1",
        "SELECT set_config('app.tenant', $1, true)",
        "SELECT set_config('app.tenant', $1, $2)",
        "SELECT set_config(name, 'false', true) FROM settings",
        "SELECT set_config('app.tenant')",
        "SELECT pg_advisory_xact_lock(1), pg_try_advisory_xact_lock_shared(1)",
        "SELECT 'pg_advisory_lock(1)', $1",
        "UPDATE a SET b = 'SET app.tenant = 1' WHERE c = false",
        "NOTIFY orders",
        "PREPARE TRANSACTION 'a'",
        "CREATE TEMP TABLE found (id int) ON COMMIT DROP",
        "CREATE TEMPORARY TABLE found ON COMMIT DROP AS SELECT id FROM users",
        "CREATE TABLE temp (id int)",
        "PRAGMA foreign_keys = ON",
        "RESET ALL",
        "SELECT discard, listen FROM a",
    ];
    check_queries("pooled-session", &queries, &[]);
}

#[test]
fn knows_what_gives_its_connection_back() {
    for (parameters, body, reported) in [
        ("a: A", "sqlx::query(SET).execute(&pool).await?;", &[2][..]),
        (
            "store: &Pool<Postgres>",
            "sqlx::query(SET).execute(store).await?;",
            &[2],
        ),
        (
            "State(store): State<PgPool>",
            "sqlx::query(SET).execute(&store).await?;",
            &[2],
        ),
        (
            "a: DatabaseConnection",
            "a.execute_unprepared(SET).await?;",
            &[2],
        ),
        (
            "a: A",
            "let p = PgPool::connect(a).await?;\nsqlx::query(SET).execute(&p).await?;",
            &[3],
        ),
        (
            "a: A",
            "sqlx::query(SET).execute(get_pool().await).await?;",
            &[2],
        ),
        (
            "a: A",
            "sqlx::query(SET).execute(state.pool()).await?;",
            &[2],
        ),
        (
            "a: A",
            "let mut tx = a.begin().await?;\nsqlx::query(SET).execute(&mut *tx).await?;",
            &[3],
        ),
        // Nothing resets one that was borrowed.
        (
            "a: A",
            "let mut c = pool.acquire().await?;\nsqlx::query(SET).execute(&mut *c).await?;",
            &[3],
        ),
        (
            "a: A",
            "let c = pool.get().await?;\nc.batch_execute(LOCK).await?;",
            &[3],
        ),
        (
            "a: A",
            "sqlx::query(&format!(\"SET app.a = '{a}'\")).execute(&pool).await?;",
            &[2],
        ),
        // A connection that the code holds, and one that it cleans.
        (
            "conn: &mut PgConnection",
            "sqlx::query(SET).execute(conn).await?;",
            &[],
        ),
        (
            "db: &mut PgConnection",
            "sqlx::query(SET).execute(db).await?;",
            &[],
        ),
        (
            "a: impl Executor",
            "sqlx::query(SET).execute(a).await?;",
            &[],
        ),
        (
            "a: A",
            "let mut c = pool.acquire().await?;\nsqlx::query(SET).execute(&mut *c).await?;\nsqlx::query(\"RESET ALL\").execute(&mut *c).await?;",
            &[],
        ),
        (
            "a: A",
            "let mut c = pool.acquire().await?;\nsqlx::query(LOCK).execute(&mut *c).await?;\nsqlx::query(UNLOCK).execute(&mut *c).await?;",
            &[],
        ),
        (
            "a: A",
            "let mut c = pool.acquire().await?.detach();\nsqlx::query(SET).execute(&mut c).await?;",
            &[],
        ),
        (
            "a: A",
            "let mut c = pool.acquire().await?;\nsqlx::query(\"LISTEN orders\").execute(&mut *c).await?;",
            &[],
        ),
        (
            "a: A",
            "let mut c = conn.begin().await?;\nsqlx::query(SET).execute(&mut *c).await?;",
            &[],
        ),
        (
            "a: A",
            "sqlx::query(SET).execute(a).await?; sqlx::query(SET); sqlx::query(SET).execute(a[0]);",
            &[],
        ),
        (
            "a: A",
            "sqlx::query(\"INSERT INTO docs VALUES ($1)\").bind(\"SET app.a = 1\").execute(&pool);",
            &[],
        ),
    ] {
        let code = in_function(parameters, body)
            + "const SET: &str = \"SET app.tenant = 1\";\n\
               const LOCK: &str = \"SELECT pg_advisory_lock(1)\";\n\
               const UNLOCK: &str = \"SELECT pg_advisory_unlock(1)\";\n";
        assert_eq!(
            lines("pooled-session", &code),
            reported,
            "{parameters}: {body}"
        );
    }
}

#[test]
fn leaves_duckdb_alone() {
    let code =
        "use duckdb::Connection;\nfn f(db: &Pool) { db.execute(\"SET threads = 4\", []); }\n";
    assert_eq!(lines("pooled-session", code), [0; 0]);
}

// query-in-loop

#[test]
fn reports_query_in_loop() {
    for (body, want) in [
        (
            "for id in ids {\n    sqlx::query(\"SELECT name FROM users WHERE id = $1\").bind(id).fetch_one(pool).await?;\n}",
            vec![3],
        ),
        (
            "for id in ids {\n    sqlx::query_as::<_, User>(\"SELECT id FROM users WHERE id = $1\").bind(id).fetch_optional(pool).await?;\n}",
            vec![3],
        ),
        (
            "for id in ids {\n    sqlx::query!(\"UPDATE users SET seen = true WHERE id = $1\", id).execute(pool).await?;\n}",
            vec![3],
        ),
        (
            "for page in pages {\n    sqlx::query(\"SELECT body FROM pages WHERE id = $1\").bind(page.id).fetch_one(pool).await?;\n}",
            vec![3],
        ),
        (
            "for user in users {\n    let uid = user.id;\n    sqlx::query(\"SELECT name FROM profiles WHERE user_id = $1\").bind(uid).fetch_one(pool).await?;\n}",
            vec![4],
        ),
        (
            "for id in ids {\n    conn.execute(\"DELETE FROM jobs WHERE id = ?1\", [id])?;\n}",
            vec![3],
        ),
        // Nested inner loop inside a chunked or tiny outer loop MUST still report.
        (
            "for chunk in ids.chunks(100) {\n    for id in chunk {\n        sqlx::query(\"DELETE FROM jobs WHERE id = $1\").bind(id).execute(pool).await?;\n    }\n}",
            vec![4],
        ),
        (
            "for table in [\"a\", \"b\"] {\n    for id in ids {\n        sqlx::query(\"SELECT name FROM users WHERE id = $1\").bind(id).fetch_one(pool).await?;\n    }\n}",
            vec![4],
        ),
    ] {
        let code = in_function(
            "pool: &PgPool, conn: &Connection, ids: &[i64], pages: &[Page], users: &[User]",
            body,
        );
        assert_eq!(lines("query-in-loop", &code), want, "{body}");
    }
}

#[test]
fn passes_batched_fixed_and_retry_loops() {
    for body in [
        "sqlx::query(\"SELECT name FROM users WHERE id = ANY($1)\").bind(ids).fetch_all(pool).await?;",
        "for chunk in ids.chunks(500) {\n    sqlx::query(\"SELECT name FROM users WHERE id = ANY($1)\").bind(chunk).fetch_all(pool).await?;\n}",
        "for batch in batches {\n    sqlx::query(\"INSERT INTO events (id) SELECT * FROM UNNEST($1)\").bind(batch).execute(pool).await?;\n}",
        "for status in [\"open\", \"pending\"] {\n    sqlx::query(\"UPDATE jobs SET seen = true WHERE status = $1\").bind(status).execute(pool).await?;\n}",
        "for id in &[1, 2, 3] {\n    sqlx::query(\"DELETE FROM jobs WHERE id = $1\").bind(id).execute(pool).await?;\n}",
        "for i in 0..3 {\n    sqlx::query(\"DELETE FROM jobs WHERE id = $1\").bind(i).execute(pool).await?;\n}",
        "// batch inserts inside a single transaction\nfor item in items {\n    sqlx::query(\"INSERT INTO items (name) VALUES ($1)\").bind(item).execute(&mut *tx).await?;\n}",
        "for _ in 0..3 {\n    match sqlx::query(\"SELECT name FROM users WHERE id = $1\").bind(id).fetch_one(pool).await {\n        Ok(row) => return Ok(()),\n        Err(_) => continue,\n    }\n}",
        // Job poller, keyset pagination, batched DELETE ... LIMIT, channel worker, and loop-independent query.
        "loop {\n    let job = sqlx::query(\"SELECT id FROM jobs ORDER BY id LIMIT 1 FOR UPDATE SKIP LOCKED\").fetch_optional(pool).await?;\n    if job.is_none() { break; }\n}",
        "while let Some(cursor) = next_cursor {\n    let rows = sqlx::query(\"SELECT id FROM events WHERE id > $1 ORDER BY id LIMIT 100\").bind(cursor).fetch_all(pool).await?;\n    next_cursor = rows.last().map(|r| r.id);\n}",
        "loop {\n    let done = sqlx::query(\"DELETE FROM expired WHERE id IN (SELECT id FROM expired LIMIT 1000)\").execute(pool).await?;\n    if done.rows_affected() == 0 { break; }\n}",
        "while let Some(job) = rx.recv().await {\n    sqlx::query(\"UPDATE jobs SET done = true WHERE id = $1\").bind(job.id).execute(pool).await?;\n}",
        "for _ in 0..max_batches {\n    sqlx::query(\"DELETE FROM expired WHERE id IN (SELECT id FROM expired LIMIT 1000)\").execute(pool).await?;\n}",
    ] {
        let code = in_function(
            "pool: &PgPool, tx: &mut Transaction<'_, Postgres>, ids: &[i64], items: &[&str], mut next_cursor: Option<i64>",
            body,
        );
        assert_eq!(lines("query-in-loop", &code), [0; 0], "{body}");
    }
    let migration = "async fn run(pool: &PgPool, ids: &[i64]) {\n    for id in ids { sqlx::query(\"DELETE FROM jobs WHERE id = $1\").bind(id).execute(pool).await; }\n}\n";
    assert_eq!(
        lines_of("migrations/001.rs", "query-in-loop", migration),
        [0; 0]
    );
}

/// A function that sends a query on `pool` for each ID, with the code before it. It reports the line of the query.
fn loop_on(before: &str, pool: &str) -> (String, usize) {
    let code = format!(
        "{before}\nasync fn run(pool: {pool}, ids: &[i64]) {{\n    for id in ids {{ sqlx::query(\"DELETE FROM jobs WHERE id = ?\").bind(id).execute(pool).await; }}\n}}\n"
    );
    (code, before.lines().count().max(1) + 2)
}

#[test]
fn a_query_in_a_loop_makes_no_round_trip_to_sqlite() {
    for (before, pool) in [
        ("use sqlx::{Row, SqlitePool};", "&SqlitePool"),
        ("use sqlx::SqliteConnection;", "&mut SqliteConnection"),
        ("use sqlx::{Pool, Sqlite};", "&Pool<Sqlite>"),
        (
            "use sqlx::{Sqlite, Transaction};",
            "&mut Transaction<'_, Sqlite>",
        ),
        ("", "&sqlx::sqlite::SqlitePool"),
        ("use rusqlite::Connection;", "&Connection"),
        ("use rusqlite as db;", "&db::Connection"),
        ("struct Store { pool: SqlitePool }", "&Db"),
        ("type Db = SqlitePool;", "&Db"),
        (
            "impl Db { fn new(pool: SqlitePool) -> Self { todo!() } }",
            "&Db",
        ),
        ("use std::any::Any;\nuse sqlx::SqlitePool;", "&SqlitePool"),
        // What the text says of another database is no use of one.
        (
            "// Unlike Postgres and MySQL, this is a file.",
            "&SqlitePool",
        ),
    ] {
        let (code, _) = loop_on(before, pool);
        assert_eq!(lines("query-in-loop", &code), [0; 0], "{code}");
    }
}

#[test]
fn a_file_that_only_mentions_sqlite_sends_its_queries_to_a_server() {
    for (before, pool) in [
        ("// Unlike SQLite, this is a server.", "&PgPool"),
        ("use sqlx::{PgPool, SqlitePool};", "&PgPool"),
        (
            "#[cfg(feature = \"sqlite\")]\nmod local;",
            "&mut PgConnection",
        ),
        ("const LOCAL: &str = \"sqlite://dev.db\";", "&AnyPool"),
        // Without a name of the server, SQLite still has to be what the code runs on.
        ("/// Unlike SQLite, this is a server.", "&Db"),
        ("const LOCAL: &str = \"sqlite://dev.db\";", "&Db"),
        ("#[cfg(feature = \"sqlite\")]\nmod local;", "&Db"),
        (
            "fn is_file(kind: Kind) -> bool { kind == Kind::Sqlite }",
            "&Db",
        ),
        ("use crate::sqlite::Row;", "&Db"),
        (
            "#[cfg(test)]\nmod tests { fn open() -> SqlitePool { todo!() } }",
            "&Db",
        ),
        (
            "#[cfg(test)]\nimpl Db { fn new(pool: SqlitePool) -> Self { todo!() } }",
            "&Db",
        ),
        ("#[cfg(test)]\nstruct Local { pool: SqlitePool }", "&Db"),
        ("#[cfg(test)]\ntype Local = SqlitePool;", "&Db"),
        (
            "impl Db { #[cfg(test)] fn new(pool: SqlitePool) -> Self { todo!() } }",
            "&Db",
        ),
        // A file that knows a server too may send the query there.
        ("use sqlx::Postgres;", "&SqlitePool"),
        ("use sqlx::MySqlPool;", "&SqlitePool"),
        ("use sqlx::{Any, Pool};", "&SqlitePool"),
        ("use sqlx::any::AnyConnection;", "&SqlitePool"),
        (
            "cfg_if! { if #[cfg(a)] { type Db = PgPool; } }",
            "&SqlitePool",
        ),
    ] {
        let (code, line) = loop_on(before, pool);
        assert_eq!(lines("query-in-loop", &code), [line], "{code}");
    }
}

// Forms that got past a rule, and correct code that a rule refused.

#[test]
fn a_bound_value_is_no_condition() {
    let queries = [
        "UPDATE users SET tags = ARRAY[$1]",
        "UPDATE users SET active = CASE WHEN $1 THEN 1 ELSE 0 END",
        "UPDATE users SET active = NOT $1",
        "UPDATE users SET name = coalesce($1, name), age = age % ?",
    ];
    check_queries("write-needs-where", &queries, &[2]);
    check_queries(
        "write-needs-where",
        &["UPDATE users SET active = CASE WHEN $1 THEN 1 ELSE 0 END WHERE id = $2"],
        &[],
    );
}

#[test]
fn a_type_with_arguments_hides_no_query() {
    check(
        "select-columns",
        &[
            (
                "sqlx::query_as!(Row<i64>, \"SELECT * FROM users\").fetch_all(p);",
                &[2],
            ),
            (
                "sqlx::query_as_unchecked!(app::Row<'_, i64>, \"SELECT * FROM users WHERE id = $1\", a).fetch_one(p);",
                &[2],
            ),
            (
                "sqlx::query_as!(Row<i64>, \"SELECT id FROM users\").fetch_all(p);",
                &[],
            ),
        ],
    );
}

#[test]
fn reports_a_diesel_table_of_the_dsl() {
    let glob = "use crate::schema::users::dsl::*;";
    let named = "use crate::schema::users::dsl::users;";
    for (uses, parameters, body, reported) in [
        (glob, "c: C", "diesel::delete(users).execute(c)", &[3][..]),
        (
            named,
            "c: C",
            "diesel::update(users).set(active.eq(false)).execute(c)",
            &[3],
        ),
        (
            named,
            "c: C",
            "diesel::delete(users.filter(id.eq(a))).execute(c)",
            &[],
        ),
        (
            named,
            "c: C",
            "diesel::delete(users).filter(id.eq(a)).execute(c)",
            &[],
        ),
        // One row that somebody has, and a query that has its filter.
        (
            glob,
            "c: C, user: &User",
            "diesel::delete(user).execute(c)",
            &[],
        ),
        (
            glob,
            "c: C",
            "for one in found { diesel::delete(one).execute(c); }",
            &[],
        ),
        (
            glob,
            "c: C",
            "let old = users.filter(a); diesel::delete(old).execute(c)",
            &[],
        ),
        ("", "c: C", "diesel::delete(users).execute(c)", &[]),
    ] {
        let code = format!("{uses}\nfn f({parameters}) {{\n{body}\n}}\n");
        assert_eq!(lines("write-needs-where", &code), reported, "{body}");
    }
}

#[test]
fn passes_a_table_that_is_filled_again() {
    let clear = "sqlx::query(\"DELETE FROM tags\").execute(&mut *tx).await?;";
    let add =
        "sqlx::query(\"INSERT INTO tags (name) VALUES ($1)\").bind(tag).execute(&mut *tx).await?;";
    let fill = format!("for tag in names {{\n{add}\n}}");
    let owned = "for tag in names {\nsqlx::query(\"INSERT INTO tags (owner, name) VALUES ($1, $2)\").bind(user_id).bind(tag).execute(&mut *tx).await?;\n}";
    let begin = "let mut tx = pool.begin().await?;";
    for (parameters, body, reported) in [
        (
            "pool: &PgPool, names: Vec<String>",
            format!("{begin}\n{clear}\n{fill}"),
            &[][..],
        ),
        (
            "tx: &mut Transaction<'_, Postgres>, names: &[String], seen: &Progress",
            format!("{clear}\n{fill}"),
            &[],
        ),
        (
            "pool: &PgPool, names: Vec<String>",
            format!(
                "{begin}\n{clear}\nlet mut q = QueryBuilder::new(\"INSERT INTO tags (name) \");\nq.push_values(names, bind);\nq.build().execute(&mut *tx).await?;"
            ),
            &[],
        ),
        // The rows belong to one user, whose name is what the DELETE forgot.
        (
            "tx: &mut Transaction<'_, Postgres>, user: i64, names: &[String]",
            format!(
                "{clear}\nfor tag in names {{\nsqlx::query(\"INSERT INTO tags (owner, name) VALUES ($1, $2)\").bind(user).bind(tag).execute(&mut *tx).await?;\n}}"
            ),
            &[2],
        ),
        // So they do when the name goes through a variable, or a pattern takes it out of a parameter.
        (
            "tx: &mut Transaction<'_, Postgres>, user: &User, names: &[String]",
            format!("{clear}\nlet user_id = user.id;\n{owned}"),
            &[2],
        ),
        (
            "tx: &mut Transaction<'_, Postgres>, user: &User, names: &[String]",
            format!("{clear}\nlet User {{ id, .. }} = user;\nlet user_id = *id;\n{owned}"),
            &[2],
        ),
        (
            "tx: &mut Transaction<'_, Postgres>, (user_id, names): (i64, Vec<String>)",
            format!("{clear}\n{owned}"),
            &[2],
        ),
        (
            "State(pool): State<PgPool>, Path((team, user_id)): Path<(i64, i64)>, Json(names): Json<Vec<String>>",
            format!("{begin}\n{clear}\n{owned}"),
            &[3],
        ),
        (
            "(pool, user_id): (&PgPool, i64), names: Vec<String>",
            format!("{begin}\n{clear}\n{owned}"),
            &[3],
        ),
        (
            "tx: &mut Transaction<'_, Postgres>, user_id: i64, names: Vec<String>",
            format!(
                "{clear}\nlet rows = names.iter().map(|name| (user_id, name));\nlet mut q = QueryBuilder::new(\"INSERT INTO tags (owner, name) \");\nq.push_values(rows, bind);\nq.build().execute(&mut *tx).await?;"
            ),
            &[2],
        ),
        // These rows say nothing of one user.
        (
            "tx: &mut Transaction<'_, Postgres>, names: &[String]",
            format!(
                "{clear}\nlet user_id = names.len();\nlet all = names.iter();\n{}",
                owned.replace("in names", "in all")
            ),
            &[],
        ),
        (
            "tx: &mut Transaction<'_, Postgres>, update: Update",
            format!(
                "{clear}\n{}",
                fill.replace("in names", "in update.names")
                    .replace("bind(tag)", "bind(tag.name)")
            ),
            &[],
        ),
        (
            "(tx, names): (&mut Transaction<'_, Postgres>, Vec<String>)",
            format!("{clear}\n{fill}"),
            &[],
        ),
        // The DELETE takes away what the loop has just put in, or what the last turn did.
        (
            "tx: &mut Transaction<'_, Postgres>, names: &[String]",
            format!("{fill}\n{clear}"),
            &[5],
        ),
        (
            "tx: &mut Transaction<'_, Postgres>, names: &[String]",
            format!("for tag in names {{\n{clear}\n{add}\n}}"),
            &[3],
        ),
        (
            "tx: &mut Transaction<'_, Postgres>, names: Vec<String>",
            format!(
                "let mut q = QueryBuilder::new(\"INSERT INTO tags (name) \");\nq.push_values(names, bind);\nq.build().execute(&mut *tx).await?;\n{clear}"
            ),
            &[5],
        ),
        (
            "pool: &PgPool, names: Vec<String>",
            format!(
                "loop {{\n{begin}\n{clear}\n{fill}\nif tx.commit().await.is_ok() {{ break; }}\n}}"
            ),
            &[],
        ),
        // Another request can see the empty table, and one row fills no table.
        (
            "pool: &PgPool, names: Vec<String>",
            fill.replace("&mut *tx", "pool") + "\n" + &clear.replace("&mut *tx", "pool"),
            &[5],
        ),
        (
            "tx: &mut Transaction<'_, Postgres>, tag: String",
            format!("{clear}\n{add}"),
            &[2],
        ),
        (
            "tx: &mut Transaction<'_, Postgres>, names: &[String]",
            format!("sqlx::query(\"DELETE FROM users\").execute(&mut *tx).await?;\n{fill}"),
            &[2],
        ),
        (
            "tx: &mut Transaction<'_, Postgres>, names: &[String]",
            format!("sqlx::query(\"UPDATE tags SET a = 1\").execute(&mut *tx).await?;\n{fill}"),
            &[2],
        ),
    ] {
        let code = in_function(parameters, &body);
        assert_eq!(lines("write-needs-where", &code), reported, "{code}");
    }
}

#[test]
fn knows_a_folder_of_migrations_by_its_words() {
    let code = "async fn f(c: C) { sqlx::query(\"DELETE FROM users\").execute(c).await; }\n";
    for (path, reported) in [
        ("src/db_migrations/v2.rs", &[][..]),
        ("src/seed_data/users.rs", &[]),
        ("src/account_setup/users.rs", &[1]),
        ("src/immigration/users.rs", &[1]),
    ] {
        assert_eq!(
            lines_of(path, "write-needs-where", code),
            reported,
            "{path}"
        );
    }
}

#[test]
fn a_rebuild_means_every_row() {
    for (name, reported) in [("rebuild_index", &[][..]), ("build_index", &[1])] {
        let code = format!(
            "async fn {name}(conn: &mut PgConnection) {{ sqlx::query(\"DELETE FROM words\").execute(conn).await; }}"
        );
        assert_eq!(lines("write-needs-where", &code), reported, "{name}");
    }
}
