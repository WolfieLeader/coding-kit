import pytest
from conftest import Run

IMPORTS = "from sqlalchemy import and_, delete, select, text, update\n"


def lines(run: Run, rule: str, code: str, name: str = "main.py") -> list[int]:
    """The lines that get a report of this rule."""
    _, out, err = run({name: code})
    assert err == []
    return [int(line.split(":")[1]) for line in out if f": {rule}: " in line]


def in_function(body: str, parameters: str = "self, a, b") -> str:
    """The body starts on line 3."""
    indented = "\n".join(f"    {line}" for line in body.split("\n"))
    return f"{IMPORTS}async def f({parameters}):\n{indented}\n"


# select-columns


@pytest.mark.parametrize(
    "query",
    [
        "SELECT * FROM users",
        "select * from users where id = $1",
        "SELECT DISTINCT * FROM users",
        "SELECT DISTINCT ON (user_id) * FROM visits",
        "SELECT DISTINCT ON (user_id, created_at) *, id FROM visits",
        "SELECT id, * FROM users",
        "SELECT u.* FROM users AS u",
        "SELECT app.users.* FROM app.users",
        'SELECT "u".* FROM "users" "u"',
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
        "INSERT INTO users (name) VALUES ('a') RETURNING *",
        "UPDATE users u SET name = 'a' WHERE id = 1 RETURNING u.id, u.*",
        "/* all */ SELECT -- each\n * FROM users",
        "SET LOCAL a = 1; SELECT * FROM users",
    ],
)
def test_reports_every_column(run: Run, query: str) -> None:
    code = in_function(f"return await self.pool.fetch({query!r}, a)")
    assert lines(run, "select-columns", code) == [3]


@pytest.mark.parametrize(
    "query",
    [
        "SELECT id, name FROM users",
        "SELECT count(*), count(DISTINCT u.id) FROM users u",
        "SELECT price * amount, 2 * 3 FROM orders",
        "SELECT (price + tax) * amount FROM orders",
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
        "CREATE VIEW all_users AS SELECT * FROM users",
        "SELECT 1; ",
        "SELECT *",
        "",
    ],
)
def test_passes_a_query_that_names_its_columns(run: Run, query: str) -> None:
    code = in_function(f"return await self.pool.fetch({query!r}, a)")
    assert lines(run, "select-columns", code) == []


@pytest.mark.parametrize(
    ("body", "reported"),
    [
        # How a query is put together.
        ('self.db.execute(f"SELECT * FROM users WHERE id = {b}")', [3]),
        ('self.db.execute(f"SELECT * FROM {a}.users")', [3]),
        ('t = "users"\nself.db.execute(f"SELECT * FROM {t}")', [4]),
        # Nobody can name the columns of a table that the code gets.
        ('self.db.execute(f"SELECT * FROM {a} WHERE id = {b}")', []),
        ('self.db.execute(f"SELECT t.* FROM main.{a} t")', []),
        ('self.db.execute(t"SELECT * FROM users WHERE id = {b}")', [3]),
        ('self.db.execute("SELECT * " + "FROM users" + a)', [3]),
        ('self.db.execute("SELECT * FROM %s" % a)', []),
        ('self.db.execute("SELECT * FROM {}".format(a))', []),
        ('self.db.execute(sql.SQL("SELECT * FROM {}").format(sql.Identifier(a)))', []),
        ('self.db.execute(sql.Composed([sql.SQL("SELECT * FROM users")]))', [3]),
        (
            'self.db.execute(sql.Composed([sql.SQL("SELECT * "), sql.SQL("FROM users")]))',
            [3],
        ),
        (
            'parts = [sql.SQL("SELECT * FROM users")]\nself.db.execute(sql.Composed(parts))',
            [3],
        ),
        (
            'parts = [sql.SQL("SELECT * ")]\nparts.append(sql.SQL("FROM users"))\nself.db.execute(sql.Composed(parts))',
            [3],
        ),
        ('self.db.execute(sql.Composed([sql.SQL("SELECT id FROM users")]))', []),
        (
            'self.db.execute(sql.Composed([sql.SQL("SELECT * FROM "), sql.Identifier(a)]))',
            [],
        ),
        ("columns = '*'\nself.db.execute(f\"SELECT {columns} FROM users\")", [4]),
        ('self.db.execute("SELECT * FROM a" if a else "SELECT * FROM b")', [3, 3]),
        ('self.db.execute(q := "SELECT * FROM a")', [3]),
        ('self.db.execute(statement=text("SELECT * FROM users"), more=1)', [3]),
        # Through a name, and where its text is.
        (
            'q = "SELECT * FROM users"\nif a:\n    q += " WHERE a"\nself.db.execute(q)',
            [3],
        ),
        (
            'q = "SELECT * FROM users"\nq = "SELECT id FROM users"\nself.db.execute(q)',
            [3],
        ),
        # What other code runs.
        ('return "SELECT * FROM users"', [3]),
        ('return {"all": ["SELECT * FROM users"]}', [3]),
        ('return run_query(a, "SELECT * FROM users")', [3]),
        # Not a query.
        ('return "Select * from the menu"', []),
        ('print("SELECT * FROM users")', []),
        ('self.db.execute("INSERT INTO a VALUES ($1)", "SELECT * FROM users")', []),
        ('self.db.execute(b, "SELECT * FROM users")', []),
        ("self.db.execute()", []),
        ("self.db.execute(a[0], more())", []),
        ('return run_query(a, "Select * from users")', []),
        ("q = q\nself.db.execute(q)", []),
    ],
)
def test_finds_the_queries_of_a_file(run: Run, body: str, reported: list[int]) -> None:
    code = f'{in_function(body)}LIST: str = "SELECT id FROM users"\n'
    assert lines(run, "select-columns", code) == reported


def test_finds_a_query_with_a_name_where_it_is_written(run: Run) -> None:
    code = (
        'LIST: str = "SELECT * FROM users"\ndef f(db):\n    return db.execute(LIST)\n'
    )
    assert lines(run, "select-columns", code) == [1]


@pytest.mark.parametrize(
    "name",
    [
        "tests/users.py",
        "migrations/0001_users.py",
        "app/seed_users.py",
    ],
)
def test_leaves_the_queries_of_tests_and_migrations_alone(run: Run, name: str) -> None:
    code = in_function(
        "self.db.execute('SELECT * FROM users')\nself.db.execute('DELETE FROM users')\n"
        "self.db.execute('SET app.a = 1')\nself.db.execute(delete(User))"
    )
    _, out, _ = run({name: code})
    assert out == []


@pytest.mark.parametrize(
    "name",
    [
        "app/backup.py",
        "backups/users.py",
        "app/export/jobs.py",
        "app/export_orders.py",
        "app/exporter.py",
        "scripts/dump_db.py",
    ],
)
def test_an_export_may_read_every_column_and_no_more(run: Run, name: str) -> None:
    code = in_function(
        "self.db.execute('SELECT * FROM users')\nself.db.execute('DELETE FROM jobs')\n"
        "self.db.execute('SET app.a = 1')\nself.db.execute(delete(User))"
    )
    assert lines(run, "select-columns", code, name) == []
    assert lines(run, "write-needs-where", code, name) == [4, 6]
    assert lines(run, "pooled-session", code, name) == [5]


# write-needs-where


@pytest.mark.parametrize(
    "query",
    [
        "DELETE FROM users",
        "delete from app.users",
        "DELETE FROM ONLY users AS u",
        "DELETE FROM users USING teams",
        "DELETE FROM users RETURNING id",
        "UPDATE users SET active = false",
        "UPDATE users u SET name = (SELECT name FROM teams WHERE id = u.team)",
        "UPDATE users SET name = $1, age = %s",
        "UPDATE users SET name = 'WHERE id = 1' -- WHERE id = 1",
        "WITH old AS (DELETE FROM users RETURNING id) SELECT id FROM old WHERE id > 1",
        "BEGIN; DELETE FROM users; COMMIT",
        "UPDATE OR IGNORE users SET name = 'a'",
        'DELETE FROM "app"."order_items"',
        # No name of a table says that it holds one row.
        "DELETE FROM user",
        "DELETE FROM person",
        "DELETE FROM people",
        "DELETE FROM business",
        "DELETE FROM address",
        "DELETE FROM audit_log",
        "UPDATE status SET active = false",
        "UPDATE app.local_site SET users = $1",
        "UPDATE site_settings SET theme = 'a'",
    ],
)
def test_reports_a_write_of_every_row(run: Run, query: str) -> None:
    code = in_function(f"await self.pool.execute({query!r}, a)")
    assert lines(run, "write-needs-where", code) == [3]


@pytest.mark.parametrize(
    "query",
    [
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
    ],
)
def test_passes_a_write_that_says_which_rows(run: Run, query: str) -> None:
    code = in_function(f"await self.pool.execute({query!r}, a)")
    assert lines(run, "write-needs-where", code) == []


@pytest.mark.parametrize(
    ("body", "reported"),
    [
        # Text.
        ('self.db.execute(f"DELETE FROM {a}")', [3]),
        ('self.db.execute(f"DELETE FROM {a}.{b}")', [3]),
        ('self.db.execute(f"DELETE FROM {a} {b}")', []),
        ('self.db.execute(f"UPDATE users SET a = {a}")', [3]),
        ('self.db.execute(f"UPDATE users SET {a}")', []),
        ('self.db.execute("DELETE FROM users" + a)', []),
        ('q = "DELETE FROM users"\nq += " WHERE id = 1"\nself.db.execute(q)', []),
        ('q = "DELETE FROM users"\nq += a\nself.db.execute(q)', []),
        (
            'q = "DELETE FROM users"\nif a:\n    q += " WHERE a"\nself.db.execute(q)',
            [3],
        ),
        (
            'q = "DELETE FROM users"\nif a:\n    q = f"{q} WHERE a"\nself.db.execute(q)',
            [3],
        ),
        ('q = "DELETE FROM users"\nq = f"{q} WHERE a"\nself.db.execute(q)', []),
        (
            'q = "DELETE FROM users"\nif a:\n    q += " WHERE a"\nelse:\n    q += " WHERE b"\nself.db.execute(q)',
            [],
        ),
        (
            'q = "DELETE FROM users"\nif a:\n    q += " WHERE a"\nelse:\n    raise ValueError\nself.db.execute(q)',
            [],
        ),
        (
            'if not a:\n    raise ValueError\nq = "DELETE FROM users"\nif a:\n    q += " WHERE a"\nself.db.execute(q)',
            [],
        ),
        ('q = "DELETE FROM users"\nfor c in a:\n    q += c\nself.db.execute(q)', [3]),
        ('q = "DELETE FROM users"\nwith a:\n    q += b\nself.db.execute(q)', []),
        ('q = "DELETE FROM users"\nq += " WHERE a"\nreturn q', []),
        # SQLAlchemy.
        ("self.session.execute(delete(User))", [3]),
        ("self.session.execute(statement=delete(User))", [3]),
        ("self.session.execute(stmt=update(User).values(a=1))", [3]),
        ("self.session.execute(User.__table__.delete())", [3]),
        ("self.session.execute(User.__table__.update().values(a=1))", [3]),
        ("self.session.execute(User.__table__.delete().where(User.id == a))", []),
        ("self.session.execute(update(User).values(a=1), {'x': 1})", [3]),
        ("q = update(User).values(a=1)\nself.session.execute(q, {'x': 1})", [3]),
        ("await self.session.execute(delete(User).returning(User.id))", [3]),
        ("self.session.execute(update(User).values(a=1).where())", [3]),
        ("self.session.execute(delete(User).where(User.id == a))", []),
        ("self.session.execute(update(User).filter_by(id=a).values(a=1))", []),
        ("q = delete(User)\nself.session.execute(q)", [3]),
        ("q = delete(User)\nself.session.execute(q.where(User.id == a))", []),
        ("q = delete(User)\nq = q.where(User.id == a)\nself.session.execute(q)", []),
        ("return delete(User)", []),
        ("self.session.execute(update(User), [{'id': 1, 'a': 2}])", []),
        # With a list, an ORM session finds each row by its key. One dict is for every row.
        ("self.session.execute(update(User).values(a=1), [{'id': 1}])", []),
        ("self.session.execute(update(User), params=[{'id': 1, 'a': 2}])", []),
        ("self.session.execute(update(User), [{'id': one} for one in a])", []),
        ("rows = [{'id': 1}]\nself.session.execute(update(User), rows)", []),
        ("self.session.execute(update(User), a)", []),
        ("self.session.execute(update(User), {'a': 1})", [3]),
        ("self.session.execute(update(User), params={'a': 1})", [3]),
        ("self.session.execute(update(User), dict(a=1))", [3]),
        ("self.session.execute(update(User), {**a, 'b': 1})", [3]),
        ("self.session.execute(update(User), {'a': 1} | b)", [3]),
        ("self.session.execute(update(User), {key: 1 for key in a})", [3]),
        ("self.session.execute(update(User), a.model_dump())", [3]),
        ("self.session.execute(update(User), ({'id': 1},))", [3]),
        ("rows = {'a': 1}\nself.session.execute(update(User), rows)", [4]),
        ("rows = rows\nself.session.execute(update(User), rows)", []),
        ("self.session.execute(delete(User), [{'id': 1}])", [3]),
        # A table and a connection know no key, so each dict of the list is for every row.
        ("self.session.execute(update(User.__table__), [{'a': 1}])", [3]),
        ("self.session.execute(User.__table__.update(), [{'a': 1}])", [3]),
        ("self.conn.execute(update(User), [{'a': 1}])", [3]),
        ("with engine.begin() as c:\n    c.execute(update(User), [{'a': 1}])", [4]),
        ("with engine.connect() as c:\n    c.execute(update(User), [{'a': 1}])", [4]),
        ("with session.begin() as s:\n    s.execute(update(User), [{'id': 1}])", []),
        ("tx.execute(update(User), [{'id': 1}])", []),
        (
            "self.session.execute(a)\nself.session.execute(a[0]())\nself.session.execute(q)",
            [],
        ),
        ("self.session.execute(remove(User))", []),
        ("self.session.query(User).delete()", [3]),
        ("self.session.query(User).filter(User.id == a).update({'a': 1})", []),
        ("q = q\nself.session.execute(q)", []),
        # The list of filters.
        (
            "q = []\nif a:\n    q.append(a)\nself.db.execute(delete(User).where(and_(*q)))",
            [6],
        ),
        (
            "q = list()\nif a:\n    q += [a]\nself.db.execute(delete(User).where(*q))",
            [6],
        ),
        ("q = []\nself.db.execute(delete(User).where(*[*q]))", [4]),
        ("q = []\nq.append(a)\nself.db.execute(delete(User).where(*q))", []),
        (
            "q = []\nif a:\n    q.append(a)\nif not q:\n    return\nself.db.execute(delete(User).where(*q))",
            [],
        ),
        ("self.db.execute(delete(User).where(*a, User.id == b))", []),
        ("self.db.execute(delete(User).where(*a))", []),
    ],
)
def test_follows_a_write(run: Run, body: str, reported: list[int]) -> None:
    assert lines(run, "write-needs-where", in_function(body)) == reported


@pytest.mark.parametrize(
    ("name", "parameters", "reported"),
    [
        ("delete_all", "self", []),
        ("clear_all", "cls, db: sqlite3.Connection", []),
        ("set_all_verified", "*, session: AsyncSession", []),
        # Its name says all, and it gets something that can say which.
        ("delete_all", "conn, team", [2, 3]),
        ("delete_all", "conn, *teams", [2, 3]),
        ("delete_all", "conn, **filters", [2, 3]),
        # "Clear" can mean some rows, and then the WHERE is what somebody forgot.
        ("clear_expired_sessions", "conn", [2, 3]),
        ("clear", "conn", [2, 3]),
        ("remove", "conn", [2, 3]),
    ],
)
def test_passes_a_function_whose_name_says_every_row(
    run: Run, name: str, parameters: str, reported: list[int]
) -> None:
    code = (
        f"async def {name}({parameters}):\n    conn.execute('DELETE FROM users')\n"
        "    session.execute(delete(User))\nfrom sqlalchemy import delete\n"
    )
    assert lines(run, "write-needs-where", code) == reported


def test_knows_the_query_of_a_session_by_its_name(run: Run) -> None:
    code = "def f(cache, session):\n    cache.query('a').delete()\n    session.query(User).delete()\n"
    assert lines(run, "write-needs-where", code) == [3]


def test_reports_module_prefixed_orm_writes_and_tables(run: Run) -> None:
    code = (
        "import sqlalchemy as sa\n"
        "import sqlmodel\n"
        "users = sa.Table('users', meta)\n"
        "def f(session, a):\n"
        "    session.execute(sa.delete(User))\n"
        "    session.execute(sqlmodel.delete(User))\n"
        "    session.execute(sa.update(User).values(active=False))\n"
        "    session.execute(users.delete())\n"
        "    session.execute(sa.delete(User).where(User.id == a))\n"
    )
    assert lines(run, "write-needs-where", code) == [5, 6, 7, 8]


def test_a_connection_of_a_session_knows_no_key(run: Run) -> None:
    for code, reported in [
        ("session.connection().execute(update(User), [{'a': 1}])", [3]),
        ("c = await session.connection()\nawait c.execute(update(User), rows)", [4]),
        ("session.connection().execute(update(User).where(User.id == a), rows)", []),
        ("session.execute(update(User), [{'a': 1}])", []),
    ]:
        assert lines(run, "write-needs-where", in_function(code)) == reported, code


def test_reads_the_type_of_the_values_of_a_write(run: Run) -> None:
    code = "session.execute(update(User), a)"
    for given, reported in [
        ("session, a: list[dict[str, int]]", []),
        ("session, a: Sequence[Mapping[str, int]]", []),
        ("session, a: dict[str, int]", [3]),
        ("session, a: Mapping[str, int]", [3]),
        ("session, a: typing.Mapping[str, int] | None", [3]),
    ]:
        assert lines(run, "write-needs-where", in_function(code, given)) == reported, (
            given
        )


# transaction-handle


@pytest.mark.parametrize(
    ("body", "reported"),
    [
        # Each way to take the outer handle.
        ("async with pool.transaction() as tx:\n    await pool.fetch(a)", [4]),
        (
            "async with pool.transaction() as tx:\n    async with pool.acquire() as c:\n        pass",
            [4],
        ),
        ("async with pool.transaction() as tx:\n    await run(b, db=pool)", [4]),
        (
            "async with self.pool.transaction() as tx:\n    await self.pool.fetch(a)",
            [4],
        ),
        (
            "async with get_pool().transaction() as tx:\n    await get_pool().fetch(a)",
            [4],
        ),
        ("async with pool.transaction() as tx, pool.acquire() as c:\n    pass", [3]),
        (
            "async with pool.transaction() as tx:\n    p = pool\n    await p.fetch(a)",
            [5],
        ),
        (
            "p = pool\nq = p\nasync with pool.transaction() as tx:\n    await q.fetch(a)",
            [6],
        ),
        (
            "async with db.transaction() as tx:\n    await tx.fetch(a)\n    await db.fetch(a)",
            [5],
        ),
        (
            "async with store.begin() as tx:\n    await add(tx)\n    await store.fetch(a)",
            [5],
        ),
        (
            "with engine.begin() as conn:\n    conn.execute(a)\n    engine.connect().execute(b)",
            [5],
        ),
        (
            "with engine.begin() as conn:\n    session.execute(a)\n    session.add(b)",
            [4, 5],
        ),
        ("with engine.begin() as tx:\n    conn.execute(a)", [4]),
        ("with session.begin():\n    session.add(a)\n    engine.connect()", [5]),
        ("with conn.transaction():\n    conn.execute(a)\n    db.execute(a)", [5]),
        ("async with unit_of_work() as tx:\n    await pool.fetch(a)", [4]),
        (
            "async with pool.transaction() as tx:\n    if a:\n        await add(lambda: pool.fetch(a))",
            [5],
        ),
        # What runs in the transaction.
        ("async with conn.transaction():\n    await conn.execute(a)", []),
        ("async with conn.transaction() as tx:\n    await conn.execute(a)", []),
        (
            "async with pool.acquire() as conn, conn.transaction():\n    await conn.execute(a)",
            [],
        ),
        ("with session.begin():\n    session.execute(a)\n    run(session)", []),
        ("with db.session.begin():\n    db.session.execute(a)\n    db.execute(a)", []),
        ("async with db.transaction():\n    await db.execute(a)", []),
        ("with db.transaction() as tx:\n    db.execute(a)\n    tx.rollback()", []),
        (
            "with engine.begin() as conn:\n    session = Session(conn)\n    session.add(a)",
            [],
        ),
        (
            "with engine.begin() as conn:\n    with conn.cursor() as cur:\n        cur.execute(a)",
            [],
        ),
        ("async with with_tx(conn) as tx:\n    await conn.execute(a)", []),
        ("with self.transaction() as tx:\n    self.execute(a)", []),
        ("with db.atomic() as tx:\n    db.execute(a)", []),
        # What runs nothing, or later.
        (
            "async with pool.transaction() as tx:\n    logger.info('a', pool)\n    pool.get_size()",
            [],
        ),
        (
            "async with pool.transaction() as tx:\n    asyncio.create_task(run(pool))",
            [],
        ),
        (
            "async with pool.transaction() as tx:\n    async def g():\n        await pool.fetch(a)",
            [],
        ),
        ("async with pool.transaction() as tx:\n    fetch(session, a)", []),
        (
            "async with pool.transaction() as tx:\n    a.execute(b)\n    run(a, b())\n    a[b].fetch(1)",
            [],
        ),
        (
            "async with pool.transaction() as tx:\n    await tx.fetch(a)\nawait pool.fetch(a)",
            [],
        ),
        ("with open(a) as tx_file:\n    pool.execute(a)", []),
        ("with lock:\n    pool.execute(a)  # tx", []),
    ],
)
def test_reads_a_transaction(run: Run, body: str, reported: list[int]) -> None:
    assert lines(run, "transaction-handle", in_function(body)) == reported


@pytest.mark.parametrize(
    ("parameters", "body", "reported"),
    [
        ("tx", "await tx.execute(a)\nawait pool.execute(a)", [4]),
        ("self, outer_tx", "await outer_tx.execute(a)\nawait run(self.pool)", [4]),
        # The caller chose this one.
        ("tx, pool", "await tx.execute(a)\nawait pool.execute(a)", []),
        # A payment is a transaction too.
        ("transaction, a", "await pool.execute(a, transaction.amount)", []),
    ],
)
def test_reads_a_function_that_gets_the_transaction(
    run: Run, parameters: str, body: str, reported: list[int]
) -> None:
    assert lines(run, "transaction-handle", in_function(body, parameters)) == reported


def test_leaves_the_transactions_of_tests_alone(run: Run) -> None:
    code = in_function("async with pool.transaction() as tx:\n    await pool.fetch(a)")
    assert lines(run, "transaction-handle", code, "tests/test_a.py") == []


# stale-write

READ = 'row = await self.conn.fetchrow("SELECT id, balance FROM accounts WHERE id = $1", a)\n'
WRITE = '"UPDATE accounts SET balance = $1 WHERE id = $2"'


@pytest.mark.parametrize(
    "body",
    [
        f'{READ}await self.conn.execute({WRITE}, row["balance"] - b, a)',
        f"{READ}await self.conn.execute({WRITE}, row.balance + b, a)",
        f'{READ}await self.conn.execute({WRITE}, max(0, int(row["balance"]) - b), a)',
        f'{READ}await self.conn.execute({WRITE}, (row["balance"] or 0) - b - 1, a)',
        f'{READ}await self.conn.execute({WRITE}, row["balance"] - b if b else 0, a)',
        f'{READ}self.conn.execute("UPDATE accounts SET balance = %s WHERE id = %s", (row["balance"] - b, a))',
        f'{READ}self.conn.execute("UPDATE accounts SET id = ?, balance = ? WHERE id = ?", [1, row["balance"] - b, a])',
        f'{READ}self.conn.execute("UPDATE accounts SET balance = ?2 WHERE id = ?1", (a, row["balance"] - b))',
        f'{READ}self.conn.execute("UPDATE accounts SET balance = %(n)s", {{"n": row["balance"] - b}})',
        f'{READ}self.conn.execute(text("UPDATE accounts SET balance = :n"), dict(n=row["balance"] - b))',
        f'{READ}self.conn.execute(text("UPDATE accounts SET balance = :n").bindparams(n=row["balance"] - b))',
        f'{READ}self.conn.execute(f"UPDATE accounts SET balance = {{row["balance"] - b}} WHERE id = {{a}}")',
        (
            f'{READ}self.conn.execute("UPDATE accounts SET balance = \'" + str(b) + "\', x = " + row.balance)'
            f"\nself.conn.execute({WRITE}, row.balance - b, a)"
        ),
        f"{READ}await self.conn.execute({WRITE}, row[1] - b, a)",
        f'{READ}self.session.execute(update(Account).where(Account.id == a).values(balance=row["balance"] - b))',
        f'{READ}self.session.execute(update(Account).values(balance=row["balance"] - b).where(Account.id == a))',
        f'{READ}self.session.execute(update(Account).values({{"balance": row["balance"] - b}}))',
        f'{READ}self.session.execute(update(Account).values({{Account.balance: row["balance"] - b}}))',
    ],
)
def test_reports_a_number_that_was_read(run: Run, body: str) -> None:
    last = 3 + body.count("\n")
    assert lines(run, "stale-write", in_function(body)) == [last]


@pytest.mark.parametrize(
    "read",
    [
        "n = await self.conn.fetchval('SELECT balance FROM accounts')",
        "n = self.conn.execute('SELECT * FROM accounts').fetchone()[0]",
        "self.cur.execute('SELECT balance FROM accounts')\nn = self.cur.fetchone()[0]",
        "self.cur.execute('SELECT balance FROM accounts')\nn, = self.cur.fetchone()",
        "n = int(self.conn.execute('SELECT balance FROM accounts').scalar_one())",
        "n = self.session.scalar(select(Account.balance).where(Account.id == a))",
        "q = select(Account.balance)\nn = self.session.scalars(q).one()",
        "n = self.session.get(Account, a).balance",
        "row = self.session.execute(select(Account)).scalar_one()\nn = row.balance",
        "for n in self.conn.execute('SELECT balance FROM accounts').scalars():\n    pass",
    ],
)
def test_knows_what_was_read(run: Run, read: str) -> None:
    write = f"await self.conn.execute({WRITE}, n - b, a)"
    line = 4 + read.count("\n")
    assert lines(run, "stale-write", in_function(f"{read}\n{write}")) == [line]
    changed = f"{read}\nn -= b\nawait self.conn.execute({WRITE}, n, a)"
    assert lines(run, "stale-write", in_function(changed)) == [line + 1]
    held = f"{read}\nnext_n = n - b\nvalues = (next_n, a)\n"
    held += (
        "self.conn.execute('UPDATE accounts SET balance = %s WHERE id = %s', values)"
    )
    assert len(lines(run, "stale-write", in_function(held))) == 1


@pytest.mark.parametrize(
    "body",
    [
        # The database counts, or somebody waits.
        f'{READ}self.conn.execute("UPDATE accounts SET balance = balance - $1 WHERE id = $2", row["balance"] - b, a)',
        f'{READ}self.conn.execute("SELECT 1 FROM accounts FOR UPDATE")\nself.conn.execute({WRITE}, row.balance - b, a)',
        f'{READ}self.conn.execute("SELECT pg_advisory_xact_lock(1)")\nself.conn.execute({WRITE}, row.balance - b, a)',
        f'{READ}self.conn.execute("BEGIN IMMEDIATE")\nself.conn.execute({WRITE}, row.balance - b, a)',
        f"{READ}async with self.lock:\n    self.conn.execute({WRITE}, row.balance - b, a)",
        f"{READ}lock_account(a)\nself.conn.execute({WRITE}, row.balance - b, a)",
        f"{READ}select(Account).with_for_update()\nself.conn.execute({WRITE}, row.balance - b, a)",
        f'{READ}self.conn.transaction(isolation="serializable")\nself.conn.execute({WRITE}, row.balance - b, a)',
        # The WHERE compares.
        f'{READ}self.conn.execute({WRITE[:-1]} AND balance = $3", row.balance - b, a, row.balance)',
        f'{READ}self.conn.execute({WRITE[:-1]} AND updated_at = $3", row.balance - b, a, c)',
        f"{READ}self.db.execute(update(Account).where(Account.balance == row.balance).values(balance=row.balance - b))",
        f"{READ}self.db.execute(update(Account).where(Account.version == c).values(balance=row.balance - b))",
        f"{READ}self.db.execute(update(Account).values(balance=row.balance - b).where(Account.version == c))",
        f"{READ}self.db.execute(update(Account).values(balance=row.balance - b).where(Account.balance == row.balance))",
        (
            f"{READ}stmt = update(Account).values(balance=row.balance - b)\n"
            "stmt = stmt.where(Account.version == c)\n"
            "self.db.execute(stmt)"
        ),
        # Nothing is counted.
        f"{READ}self.conn.execute({WRITE}, row.balance, a)",
        f"{READ}self.conn.execute({WRITE}, b - 1, a)",
        f"{READ}self.conn.execute({WRITE}, row.other - 1, a)",
        f"{READ}self.conn.execute({WRITE}, row.balance * 2, a)",
        f'{READ}self.conn.execute({WRITE}, row.balance + "/" + b, a)',
        f"{READ}self.conn.execute({WRITE}, row.balance + timedelta(days=1), a)",
        f"{READ}self.conn.execute({WRITE}, request.balance - 1, a)",
        f"{READ}self.conn.execute({WRITE})",
        f"{READ}self.db.execute(update(Account).values(balance=Account.balance - b))",
        f"{READ}self.db.execute(other(Account).values(balance=row.balance - b))",
        (
            "n = await self.conn.fetchval('SELECT version FROM accounts')\n"
            "self.conn.execute('UPDATE accounts SET version = $1', n + 1)"
        ),
        (
            "n = await self.conn.fetchval('SELECT age FROM accounts')\n"
            f"self.conn.execute({WRITE}, n + 1, a)"
        ),
        (
            "n = await self.conn.fetchval('DELETE FROM accounts WHERE a RETURNING balance')\n"
            f"self.conn.execute({WRITE}, n + 1, a)"
        ),
        (
            "n = n\nn = other(self)\nn += 'a'\nself.cur.fetchone()\n"
            f"self.conn.execute({WRITE}, n, self.cur.fetchone()[0] - 1)"
        ),
    ],
)
def test_passes_a_write_that_loses_nothing(run: Run, body: str) -> None:
    assert lines(run, "stale-write", in_function(body)) == []


def test_a_lock_on_a_pool_is_gone_before_the_next_query(run: Run) -> None:
    code = (
        "row = await self.pool.fetchrow('SELECT balance FROM accounts WHERE id = $1 FOR UPDATE', a)\n"
        f"await self.pool.execute({WRITE}, row['balance'] - b, a)"
    )
    assert lines(run, "stale-write", in_function(code)) == [4]


def test_stale_write_with_module_prefixed_orm(run: Run) -> None:
    code = (
        "import sqlalchemy as sa\n"
        "async def f(session, a, b):\n"
        "    n = session.scalar(sa.select(Account.balance).where(Account.id == a))\n"
        "    session.execute(sa.update(Account).where(Account.id == a).values(balance=n - b))\n"
    )
    assert lines(run, "stale-write", code) == [4]


# pooled-session


@pytest.mark.parametrize(
    "query",
    [
        "SET app.tenant = 'a'",
        "set search_path to app",
        "SET SESSION statement_timeout = 0",
        "SET ROLE admin",
        "SET TIME ZONE 'UTC'",
        "/* who */ SET -- the tenant\n app.tenant = 'a'; SELECT 1",
        "SELECT set_config('app.tenant', $1, false)",
        "SELECT set_config('app.tenant', concat('a', $1), 'f')",
        "SELECT set_config('app.tenant', $1, 'FALSE')",
        "SELECT set_config('app.tenant', $1, 'False')",
        "SELECT set_config('app.tenant', $1, 'F')",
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
    ],
)
def test_reports_what_stays_on_a_connection(run: Run, query: str) -> None:
    code = in_function(f"await self.pool.execute({query!r}, a)")
    assert lines(run, "pooled-session", code) == [3]


@pytest.mark.parametrize(
    "query",
    [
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
    ],
)
def test_passes_what_ends_with_the_transaction(run: Run, query: str) -> None:
    code = in_function(f"await self.pool.execute({query!r}, a)")
    assert lines(run, "pooled-session", code) == []


@pytest.mark.parametrize(
    ("parameters", "body", "reported"),
    [
        # What gives its connection back.
        ("a", "engine.execute(SET)", [3]),
        ("db: Session", "db.execute(text(SET))", [3]),
        ("db: Annotated[AsyncSession, Depends(a)]", "await db.execute(text(SET))", [3]),
        ("store: ConnectionPool", "store.execute(SET)", [3]),
        ("a", "p = await create_pool(a)\nawait p.execute(SET)", [4]),
        ("a", "async with a.transaction() as t:\n    await t.execute(SET)", [4]),
        ("a", "with engine.begin() as c:\n    c.execute(SET)", [4]),
        ("a", "with pool.connection() as c:\n    c.execute(SET)", [4]),
        # The rollback of `connect()` and `getconn()` takes a setting back, and no lock.
        ("a", "with engine.connect() as c:\n    c.execute(text(LOCK))", [4]),
        ("a", "c = pool.getconn()\nc.execute(LOCK)", [4]),
        ("a", "with engine.connect() as c:\n    c.execute(SET)\n    c.commit()", [4]),
        ("a", "with engine.connect() as c, c.begin():\n    c.execute(SET)", [4]),
        (
            "a",
            "with engine.connect() as c:\n    c.execute(SET)\n    c.execute('COMMIT')",
            [4],
        ),
        (
            "a",
            "with pool.connection() as c, c.cursor() as d:\n    d.execute(LOCK)",
            [4],
        ),
        ("a", "with Session(a) as s:\n    s.connection().execute(SET)", [4]),
        ("a", 'pool.execute(f"SET app.a = {a}")', [3]),
        ("a", "pool.execute(f\"SELECT set_config('a', {a}, {False})\")", [3]),
        # A connection that the code holds, and one that it cleans.
        ("conn", "conn.execute(SET)", []),
        ("db: Connection", "db.execute(SET)", []),
        ("a", "db = psycopg.connect(a)\ndb.execute(SET)", []),
        ("a", "with engine.connect() as c:\n    c.execute(text(SET))", []),
        ("a", "with engine.connect() as c:\n    c.execute('LISTEN orders')", []),
        (
            "a",
            "with engine.connect() as c:\n    c.execute(LOCK)\n    c.execute(UNLOCK)",
            [],
        ),
        (
            "a",
            "with engine.connect() as c:\n    t = c.begin()\n    c.execute(SET)\n    t.rollback()",
            [],
        ),
        ("a", "c = pool.getconn()\nc.execute(SET)", []),
        (
            "a",
            "with pool.connection() as c:\n    c.execute(SET)\n    c.rollback()\n    if a:\n        c.rollback()",
            [],
        ),
        ("a", "async with pool.acquire() as c:\n    await c.execute(SET)", []),
        ("a", "async with pool.acquire() as c:\n    await c.execute(LOCK)", []),
        # Each query on these can run on another connection.
        ("db: Session", "db.execute(text(SET))\ndb.execute(text('RESET ALL'))", [3]),
        ("db", "db.execute(SET)\ndb.execute('RESET ALL')", [3]),
        ("db", "db.execute(LOCK)\ndb.execute(UNLOCK)", [3, 4]),
        ("db: Session", "db.execute(text(LOCK))\ndb.execute(text(UNLOCK))", [3, 4]),
        (
            "db: Session",
            "db.execute(text(LOCK))\ndb.execute(text('RESET ALL'))",
            [3],
        ),
        (
            "a",
            "with engine.connect() as c:\n    c.execute(text(SET))\n    c.rollback()",
            [],
        ),
        (
            "a",
            "with engine.connect() as c:\n    try:\n        c.execute(text(SET))\n    finally:\n        c.rollback()",
            [],
        ),
        (
            "a",
            "with engine.connect() as c:\n    c.execute(text(SET))\n    c.commit()\n    c.rollback()",
            [4],
        ),
        (
            "a",
            "with engine.connect() as c:\n    try:\n        c.execute(text(SET))\n    except Exception:\n        c.rollback()",
            [],
        ),
        (
            "a",
            "with engine.connect() as c:\n    c.execute(text(LOCK))\n    c.rollback()",
            [4],
        ),
        (
            "a",
            "with pool.connection() as c:\n    c.execute(SET)\n    c.rollback()",
            [],
        ),
        (
            "a",
            "with pool.connection() as c:\n    try:\n        c.execute(SET)\n    except Exception:\n        c.rollback()",
            [5],
        ),
        (
            "a",
            "with pool.connection() as c:\n    c.execute(SET)\n    c.execute('RESET ALL')",
            [],
        ),
        (
            "a",
            "with pool.connection() as c:\n    c.execute(LOCK)\n    c.execute(UNLOCK)",
            [],
        ),
        # Nothing is rolled back when each statement commits by itself.
        (
            "a",
            "with engine.connect().execution_options(isolation_level='AUTOCOMMIT') as c:\n    c.execute(text(SET))",
            [4],
        ),
        (
            "a",
            "with engine.connect() as c:\n    c = c.execution_options(isolation_level='AUTOCOMMIT')\n    c.execute(text(SET))",
            [5],
        ),
        (
            "a",
            "with engine.execution_options(isolation_level='AUTOCOMMIT').connect() as c:\n    c.execute(text(SET))",
            [4],
        ),
        ("a", "c = pool.getconn()\nc.autocommit = True\nc.execute(SET)", [5]),
        ("a", "c = pool.getconn()\nc.set_autocommit(True)\nc.execute(SET)", [5]),
        (
            "a",
            "c = pool.getconn()\nc.set_isolation_level(ISOLATION_LEVEL_AUTOCOMMIT)\nc.execute(SET)",
            [5],
        ),
        ("a", "c = pool.getconn()\nc.autocommit = False\nc.execute(SET)", []),
        (
            "a",
            "with engine.connect().execution_options(stream_results=True) as c:\n    c.execute(text(SET))",
            [],
        ),
        ("a", "with pool.connection() as c:\n    c.execute('LISTEN orders')", []),
        (
            "a",
            "with pool.connection() as c:\n    c.execute('PREPARE b AS SELECT 1')",
            [],
        ),
        (
            "a",
            "a.execute(SET)\nexecute(SET)\na[0].b().execute(SET)\na[b].execute(SET)",
            [],
        ),
        ("a", "pool.execute('INSERT INTO docs VALUES ($1)', 'SET app.a = 1')", []),
    ],
)
def test_knows_what_gives_its_connection_back(
    run: Run, parameters: str, body: str, reported: list[int]
) -> None:
    code = in_function(body, parameters)
    code += (
        "SET = 'SET app.tenant = 1'\nLOCK = 'SELECT pg_advisory_lock(1)'\n"
        "UNLOCK = 'SELECT pg_advisory_unlock(1)'\n"
    )
    assert lines(run, "pooled-session", code) == reported


def test_reads_autocommit_of_the_engine_of_the_module(run: Run) -> None:
    code = (
        "from sqlalchemy import create_engine\n"
        "engine = create_engine(URL, isolation_level='AUTOCOMMIT')\n"
        "def f():\n    with engine.connect() as c:\n        c.execute(text('SET ROLE a'))\n"
    )
    assert lines(run, "pooled-session", code) == [5]
    assert (
        lines(run, "pooled-session", code.replace("AUTOCOMMIT", "SERIALIZABLE")) == []
    )


def test_leaves_duckdb_alone(run: Run) -> None:
    code = "import duckdb\ndef f(db):\n    db.execute('SET threads = 4')\n"
    assert lines(run, "pooled-session", code) == []


def test_leaves_the_writes_and_settings_of_tests_alone(run: Run) -> None:
    code = in_function(
        f"{READ}self.pool.execute({WRITE}, row.balance - b, a)\nself.pool.execute('SET a = 1')"
    )
    assert run({"test_a.py": code})[1] == []


# dead-session

ERRORS = """\
import asyncpg
import django.db
import psycopg
import sqlalchemy as sa
from django.db import IntegrityError as DjangoError, transaction
from psycopg import errors
from sqlalchemy.exc import DBAPIError, IntegrityError
"""


def dead(body: str, head: str = "async def f(self, session, conn, key, pay):") -> str:
    indented = "\n".join(f"    {line}" for line in body.split("\n"))
    return f"{ERRORS}{head}\n{indented}\n"


def attempt(
    use: str, run: str = "await session.flush()", error: str = "IntegrityError"
) -> str:
    def block(text: str) -> str:
        return "\n".join(f"    {line}" for line in text.split("\n"))

    return f"try:\n{block(run)}\nexcept {error}:\n{block(use)}"


@pytest.mark.parametrize(
    "use",
    [
        "return await session.scalar(select(Pay).where(Pay.key == key))",
        "return (await session.execute(q)).scalar_one()",
        "return await session.get(Pay, key)",
        "return session.query(Pay).filter_by(key=key).first()",
        "await session.commit()",
        "repository = PayRepository(session)\nreturn await repository.get_by_key(key)",
        "return await PayRepository(session).get_by_key(key)",
        "return await PayRepository(session).find(key)",
        "return await PayRepository.from_session(session).get_by_key(key)",
        "return await get_by_key(session, key)",
        "return await self.get_by_key(key, db=session)",
        "found = await get_by_key(session, key)\nif found is None:\n    raise\nreturn found",
        "log.info('again', key)\nreturn await session.get(Pay, key)",
        # These only have the word in their name, or roll back something else.
        "metrics.rollback_count.inc()\nreturn await session.get(Pay, key)",
        "other.rollback()\nreturn await session.get(Pay, key)",
        "await write_session.rollback()\nreturn await session.get(Pay, key)",
        "rollback_plan = None\nreturn await session.get(Pay, key)",
        "await other.execute(sa.text('ROLLBACK'))\nreturn await session.get(Pay, key)",
        "log_rollback(key)\nreturn await session.get(Pay, key)",
        # The rollback comes too late.
        "found = await session.get(Pay, key)\nawait session.rollback()\nreturn found",
        "async with session.begin_nested():\n    session.add(pay)",
    ],
)
def test_reports_a_session_after_its_error(run: Run, use: str) -> None:
    assert len(lines(run, "dead-session", dead(attempt(use)))) == 1


@pytest.mark.parametrize(
    "statement",
    [
        "session.add(pay)\nawait session.commit()",
        "await session.execute(insert(Pay).values(key=key))",
        "session.add(pay)\nawait session.scalar(q)",
    ],
)
@pytest.mark.parametrize(
    "error", ["IntegrityError", "DBAPIError as e", "(ValueError, sa.exc.DataError)"]
)
def test_reports_each_statement_and_error(run: Run, statement: str, error: str) -> None:
    code = dead(attempt("return await session.get(Pay, key)", statement, error))
    assert len(lines(run, "dead-session", code)) == 1


@pytest.mark.parametrize(
    "use",
    [
        "await session.rollback()\nreturn await session.get(Pay, key)",
        "await self._rollback(session)\nreturn await session.get(Pay, key)",
        "await session.get_transaction().rollback()\nreturn await session.get(Pay, key)",
        "db = session\nawait db.rollback()\nreturn await session.get(Pay, key)",
        "await session.close()\nreturn await session.get(Pay, key)",
        "raise",
        "raise Conflict(key) from None",
        "log.warning('there already', session)\nraise",
        "log.info('there already')",
        "session.expunge(pay)\nreturn None",
        "async with Session() as session:\n    return await session.get(Pay, key)",
        "async with Session() as fresh:\n    return await fresh.get(Pay, key)",
        "session = Session()\nreturn await session.get(Pay, key)",
        "return cache.get(key)",
        "return PayRepository(session)",
        # Nothing here shows that this one is on the same session.
        "return await repository.get_by_key(key)",
        "log.info('there already', repo.get_full_name(key))",
        "log.info('there already', Labels(session).get_label(pay))",
        "return await read_session.get(Pay, key)",
        # It rolls back in another thread, or as SQL.
        "await asyncio.to_thread(session.rollback)\nreturn await session.get(Pay, key)",
        "await session.execute(sa.text('ROLLBACK'))\nreturn await session.get(Pay, key)",
        # Another file decides what these do with it: they may roll back.
        "handle_db_error(session, error)",
        "await recover(db=session)\nreturn await session.get(Pay, key)",
        "raise db_error(session, error) from error",
        "if dialect_of(session) == 'postgresql':\n    raise Taken from error\nraise",
    ],
)
def test_passes_a_handler_that_runs_nothing_on_it(run: Run, use: str) -> None:
    assert lines(run, "dead-session", dead(attempt(use))) == []


@pytest.mark.parametrize(
    "statement",
    [
        "async with session.begin_nested():\n    session.add(pay)\n    await session.flush()",
        "async with session.begin():\n    await session.execute(q)",
        "async with savepoint(session):\n    await session.flush()",
        "async with Session() as session:\n    await session.flush()",
        "async with self.uow.savepoint():\n    await session.flush()",
        "async with unit_of_work(session):\n    await session.flush()",
        "with sentry_sdk.start_transaction(op='x'):\n    async with session.begin_nested():\n        await session.flush()",
        # What the insert leaves behind is undone, and this commit has nothing more to write.
        "async with session.begin_nested():\n    session.add(pay)\nawait session.commit()",
        "try:\n    await session.flush()\nexcept DBAPIError:\n    await session.rollback()\n    raise",
        # Another file decides what this leaves behind: it may roll back before it raises.
        "await add_pay(session, pay)",
        "await add_pay(pay, db=session)",
        # Nobody can say which of the two failed.
        "await session.execute(q)\nawait write_session.commit()",
        "session.get('user_id')\nawait write_session.commit()",
    ],
)
def test_passes_a_statement_that_something_undoes(run: Run, statement: str) -> None:
    code = dead(attempt("return await session.get(Pay, key)", statement))
    assert lines(run, "dead-session", code) == []


@pytest.mark.parametrize(
    "statement",
    [
        # It closes the session only when nothing failed.
        "await session.commit()\nawait session.close()",
        "await session.rollback()\nawait session.flush()",
        "with sentry_sdk.start_transaction(op='x'):\n    await session.flush()",
        "with sentry_sdk.start_transaction(op='x') as transaction:\n    await session.flush()",
        "rollback_plan = None\nawait session.flush()",
        "metrics.rollback_count.inc()\nawait session.flush()",
        # The savepoint ends with an error, and the session still waits for a rollback.
        "nested = await session.begin_nested()\nawait session.flush()",
        # It holds another statement.
        "async with session.begin_nested():\n    session.add(other)\nsession.add(pay)\nawait session.flush()",
        "async with session.begin_nested():\n    session.add(other)\nawait session.execute(q)",
        "async with other.begin_nested():\n    log.info(key)\nawait session.flush()",
        "try:\n    await session.flush()\nexcept DBAPIError:\n    log.info(key)\n    raise",
        "try:\n    await session.flush()\nexcept DBAPIError:\n    await other.rollback()\n    raise",
        "try:\n    log.info(key)\nexcept DBAPIError:\n    await session.rollback()\nawait session.flush()",
    ],
)
def test_reports_a_statement_that_nothing_undoes(run: Run, statement: str) -> None:
    code = dead(attempt("return await session.get(Pay, key)", statement))
    assert len(lines(run, "dead-session", code)) == 1


def test_reads_the_savepoint_that_it_rolls_back(run: Run) -> None:
    for undo, reported in {
        "await nested.rollback()": 0,
        "await other.rollback()": 1,
    }.items():
        code = dead(
            "nested = await session.begin_nested()\nother = make()\n"
            + attempt(f"{undo}\nreturn await session.get(Pay, key)")
        )
        assert len(lines(run, "dead-session", code)) == reported, undo


def test_passes_what_comes_after_the_handler(run: Run) -> None:
    code = dead(attempt("pass") + "\nreturn await session.get(Pay, key)")
    assert lines(run, "dead-session", code) == []


def test_reads_the_methods_of_the_class(run: Run) -> None:
    code = f"""{ERRORS}
class Pays(Base):
    async def add(self, pay):
        try:
            self.session.add(pay)
            await self.session.flush()
        except IntegrityError:
            return await self.METHOD(pay.key)

    async def by_key(self, key):
        return await self.session.get(Pay, key)

    async def start_again(self, key):
        await self.session.rollback()
        return await self.session.get(Pay, key)

    def label(self, key):
        return key.upper()
"""
    for method, reported in {
        "by_key": 1,
        "start_again": 0,
        "label": 0,
        # The class above it has these. One that reads no row may roll back.
        "get_by_key": 1,
        "describe": 0,
        "get_label": 0,
    }.items():
        found = lines(run, "dead-session", code.replace("METHOD", method))
        assert len(found) == reported, method


def test_reads_a_function_of_the_file(run: Run) -> None:
    code = f"""{ERRORS}
def undo(db):
    db.rollback()

def undo_all():
    db.session.rollback()

def by_key(key, db):
    return db.get(Pay, key)

def passes_on(db):
    recover(db)

def label(db, key):
    return key.upper()

def f(session, key, pay):
    try:
        SESSION.add(pay)
        SESSION.commit()
    except IntegrityError:
        CALL
        return SESSION.get(Pay, key)
"""
    for call, line in {
        "undo(session)": 0,
        "undo(db=session)": 0,
        "passes_on(session)": 0,
        "by_key(key, session)": 29,
        "label(session, key)": 30,
    }.items():
        found = lines(
            run,
            "dead-session",
            code.replace("SESSION", "session").replace("CALL", call),
        )
        assert found == [line] * bool(line), call
    code = code.replace("SESSION", "db.session")
    assert lines(run, "dead-session", code.replace("CALL", "undo_all()")) == []
    assert lines(run, "dead-session", code.replace("CALL", "flash(key)")) == [30]


@pytest.mark.parametrize(
    ("opened", "flush", "execute"),
    [
        ("sa.create_engine('postgresql://db/app')", 1, 1),
        # A flush that fails leaves the session dead on every database, and a statement only on PostgreSQL.
        ("sa.create_engine('sqlite:///app.db')", 1, 0),
        ("sa.create_engine(f'mysql+pymysql://{host}/app')", 1, 0),
        ("sa.create_engine(URL, isolation_level='AUTOCOMMIT')", 1, 0),
        ("sa.create_engine(sa.URL.create('mysql+pymysql', host=host))", 1, 0),
        ("sa.create_engine('sqlite://' if testing else URL)", 1, 0),
        # It says nothing about the other one.
        (
            "sa.create_engine(URL)\nvacuums = sa.create_engine(URL, isolation_level='AUTOCOMMIT')",
            1,
            1,
        ),
        (
            "sa.create_engine(URL)\nvacuums = engine.execution_options(isolation_level='AUTOCOMMIT')",
            1,
            1,
        ),
    ],
)
def test_reads_which_database_it_is(
    run: Run, opened: str, flush: int, execute: int
) -> None:
    for statement, reported in {
        "session.flush()": flush,
        "session.execute(q)": execute,
    }.items():
        code = dead(attempt("return session.get(Pay, key)", statement))
        found = lines(run, "dead-session", f"{code}engine = {opened}\n")
        assert len(found) == reported, statement


@pytest.mark.parametrize(
    ("line", "reported"),
    [
        ("IS_LITE = engine.dialect.name == 'sqlite'", 0),
        ("IS_OTHER = engine.dialect.name in ('mysql', 'mariadb')", 0),
        ("IS_LITE = make_url(URL).drivername != 'sqlite'", 0),
        ("IS_LITE = make_url(URL).get_backend_name() == 'sqlite'", 0),
        ("IS_ONE = engine.dialect.name == 'postgresql'", 1),
        # The word alone says nothing about the database.
        ("price_source = 'oracle'", 1),
        ("IS_ORACLE = price_source == 'oracle'", 1),
        ("DIALECT = 'sqlite'", 1),
        ("SOURCES = {'sqlite': 'sqlite:///cache.db'}", 1),
        ("import sqlite3", 1),
        ('"SQLite is for tests."', 1),
    ],
)
def test_reads_a_database_from_its_address_or_a_question_only(
    run: Run, line: str, reported: int
) -> None:
    code = dead(attempt("return session.get(Pay, key)", "session.execute(q)"))
    assert len(lines(run, "dead-session", f"{line}\n{code}")) == reported


def test_reads_the_autocommit_of_the_same_connection_only(run: Run) -> None:
    add = attempt("return session.get(Pay, key)", "session.execute(q)")
    other = "def vacuum(url):\n    engine = sa.create_engine(url, isolation_level='AUTOCOMMIT')\n"
    assert len(lines(run, "dead-session", dead(add) + other)) == 1
    for made, reported in {
        "session = Session(sa.create_engine(URL, isolation_level='AUTOCOMMIT'))": 0,
        "engine = sa.create_engine(URL, isolation_level='AUTOCOMMIT')\nsession = Session(engine)": 0,
        "session.connection(execution_options={'isolation_level': 'AUTOCOMMIT'})": 0,
        "other.connection(execution_options={'isolation_level': 'AUTOCOMMIT'})": 1,
        "engine = sa.create_engine(URL)\nvacuums = sa.create_engine(URL, isolation_level='AUTOCOMMIT')\nsession = Session(engine)": 1,
        "conn.autocommit = True": 1,
    }.items():
        code = dead(f"{made}\n{add}")
        assert len(lines(run, "dead-session", code)) == reported, made
    for made, reported in {"makers": 0, "others": 1}.items():
        head = (
            "engine = sa.create_engine(URL)\n"
            "makers = sessionmaker(engine.execution_options(isolation_level='AUTOCOMMIT'))\n"
            "others = sessionmaker(engine)\n"
        )
        code = dead(f"with {made}() as session:\n    " + add.replace("\n", "\n    "))
        assert len(lines(run, "dead-session", head + code)) == reported, made


def test_keeps_the_sessions_of_two_functions_apart(run: Run) -> None:
    code = f"""{ERRORS}
def by_key(session, key):
    return session.get(Pay, key)

def outer(session, other):
    def add(pay):
        try:
            session.add(pay)
            session.commit()
        except IntegrityError:
            return by_key(other, pay.key)
"""
    assert lines(run, "dead-session", code) == []
    assert len(lines(run, "dead-session", code.replace("(other,", "(session,"))) == 1


def test_passes_a_wrapper_that_commits_each_statement(run: Run) -> None:
    for statement, reported in {"self.db.execute(q)": 0, "self.db.commit()": 1}.items():
        code = dead(attempt("return self.db.execute(q)", statement))
        assert len(lines(run, "dead-session", code)) == reported, statement


def test_reads_the_queries_of_flask_sqlalchemy(run: Run) -> None:
    code = dead(attempt("return Pay.query.get(key)", "db.session.commit()"))
    assert len(lines(run, "dead-session", code)) == 1


AGAIN = "return await conn.fetchrow('SELECT id FROM pays WHERE key = $1', key)"
INSERT = "await conn.execute('INSERT INTO pays (key) VALUES ($1)', key)"


@pytest.mark.parametrize(
    ("body", "reported"),
    [
        # asyncpg commits each statement, unless a transaction is open.
        (attempt(AGAIN, INSERT, "asyncpg.UniqueViolationError"), 0),
        (
            "async with conn.transaction():\n    "
            + attempt(AGAIN, INSERT, "asyncpg.UniqueViolationError").replace(
                "\n", "\n    "
            ),
            1,
        ),
        (
            "async with conn.transaction():\n    "
            + attempt(
                AGAIN,
                f"async with conn.transaction():\n    {INSERT}",
                "asyncpg.UniqueViolationError",
            ).replace("\n", "\n    "),
            0,
        ),
        # psycopg opens one with the first statement.
        (attempt(AGAIN, INSERT, "errors.UniqueViolation"), 1),
        (attempt(AGAIN, INSERT, "psycopg.Error"), 1),
        ("conn.autocommit = True\n" + attempt(AGAIN, INSERT, "psycopg.Error"), 0),
        (
            "conn.set_isolation_level(ISOLATION_LEVEL_AUTOCOMMIT)\n"
            + attempt(AGAIN, INSERT, "psycopg.Error"),
            0,
        ),
        # SQL that rolls back, and PostgreSQL ends a failed transaction on COMMIT too.
        (attempt(f"conn.execute('ROLLBACK')\n{AGAIN}", INSERT, "psycopg.Error"), 0),
        (attempt(f"conn.commit()\n{AGAIN}", INSERT, "psycopg.Error"), 0),
        (
            "cur = conn.cursor()\ncur.execute('SAVEPOINT one')\n"
            + attempt(
                "cur.execute('ROLLBACK TO SAVEPOINT one')\ncur.execute(q)",
                "cur.execute(q)",
                "psycopg.Error",
            ),
            0,
        ),
        (
            "cur = conn.cursor()\ncur.execute('SAVEPOINT one')\n"
            + attempt("cur.execute(q)", "cur.execute(q)", "psycopg.Error"),
            1,
        ),
        # The cache is another connection.
        (
            attempt(
                "return redis_conn.get(key)",
                f"redis_conn.get(key)\n{INSERT}",
                "psycopg.Error",
            ),
            0,
        ),
        # SQLite undoes the statement and keeps the transaction.
        ("import sqlite3\n" + attempt(AGAIN, INSERT, "sqlite3.IntegrityError"), 0),
        # A commit that fails ends the transaction of a connection.
        (attempt(AGAIN, "conn.commit()", "errors.UniqueViolation"), 0),
        # Each query on a pool has a connection of its own.
        (
            attempt(AGAIN, INSERT, "psycopg.Error").replace("conn.", "self.pool."),
            0,
        ),
    ],
)
def test_knows_what_an_error_leaves_of_a_connection(
    run: Run, body: str, reported: int
) -> None:
    assert len(lines(run, "dead-session", dead(body))) == reported


def test_reads_how_a_class_opens_its_connection(run: Run) -> None:
    code = """
import psycopg
class Pays:
    def __init__(self, dsn):
        self.conn = psycopg.connect(dsn)

    def add(self, key):
        try:
            self.conn.execute("INSERT INTO pays (key) VALUES (%s)", (key,))
        except psycopg.errors.UniqueViolation:
            return self.conn.execute("SELECT id FROM pays WHERE key = %s", (key,))
"""
    assert lines(run, "dead-session", code) == [11]
    itself = code.replace("connect(dsn)", "connect(dsn, autocommit=True)")
    assert lines(run, "dead-session", itself) == []
    other = code.replace(
        "connect(dsn)\n",
        "connect(dsn)\n        self.other = psycopg.connect(dsn, autocommit=True)\n",
    )
    assert lines(run, "dead-session", other) == [12]


ATOMIC = "@transaction.atomic\ndef f(self, session, key, pay):"


@pytest.mark.parametrize("error", ["DjangoError", "django.db.DatabaseError"])
@pytest.mark.parametrize("statement", ["pay.save()", "Pay.objects.create(key=key)"])
@pytest.mark.parametrize(
    "use",
    [
        "return Pay.objects.get(key=key)",
        "if not Pay.objects.filter(key=key).exists():\n    raise",
        "pay.refresh_from_db()",
        "pay.status = 'failed'\npay.save(update_fields=['status'])",
        "return get_object_or_404(Pay, key=key)",
    ],
)
def test_reports_django_inside_atomic(
    run: Run, use: str, statement: str, error: str
) -> None:
    body = attempt(use, statement, error)
    assert len(lines(run, "dead-session", dead(body, ATOMIC))) == 1
    block = "with transaction.atomic():\n    " + body.replace("\n", "\n    ")
    assert len(lines(run, "dead-session", dead(block, "def f(key, pay):"))) == 1
    # Without a transaction each statement is one of its own, and the next one works.
    assert lines(run, "dead-session", dead(body, "def f(key, pay):")) == []


@pytest.mark.parametrize(
    "body",
    [
        attempt(
            "return Pay.objects.get(key=key)",
            "with transaction.atomic():\n    pay.save()",
            "DjangoError",
        ),
        # It has a savepoint of its own.
        attempt(
            "return Pay.objects.get(key=key)",
            "Pay.objects.get_or_create(key=key)",
            "DjangoError",
        ),
        attempt("storage.delete(pay.file)\nraise", "pay.save()", "DjangoError"),
        attempt("storage.save(pay.name, pay.file)", "pay.save()", "DjangoError"),
        attempt("return request.session.get(key)", "pay.save()", "DjangoError"),
        # Nothing shows that this is a row.
        attempt("workbook.save()\nraise", "pay.save()", "DjangoError"),
        attempt(
            "transaction.set_rollback(True)\nreturn Pay.objects.get(key=key)",
            "pay.save()",
            "DjangoError",
        ),
        attempt(
            "transaction.savepoint_rollback(sid)\nreturn Pay.objects.get(key=key)",
            "pay.save()",
            "DjangoError",
        ),
    ],
)
def test_passes_django_that_goes_on(run: Run, body: str) -> None:
    assert lines(run, "dead-session", dead(body, ATOMIC)) == []


@pytest.mark.parametrize(
    ("use", "statement"),
    [
        ("return Pay.objects.get(key=key)", "log_rollback(pay)\npay.save()"),
        ("return Pay.objects.get(key=key)", "rollback_plan = None\npay.save()"),
        (
            "return Pay.objects.get(key=key)",
            "sid = transaction.savepoint()\npay.save()",
        ),
        (
            "return Pay.objects.get(key=key)",
            "with start_transaction(op='x'):\n    pay.save()",
        ),
        (
            "return Pay.objects.get(key=key)",
            "with transaction.atomic():\n    log(pay)\npay.save()",
        ),
        ("log_rollback(pay)\nreturn Pay.objects.get(key=key)", "pay.save()"),
        ("metrics.rollback_count.inc()\nreturn Pay.objects.get(key=key)", "pay.save()"),
    ],
)
def test_reports_django_that_only_speaks_of_a_rollback(
    run: Run, use: str, statement: str
) -> None:
    code = dead(attempt(use, statement, "DjangoError"), ATOMIC)
    assert len(lines(run, "dead-session", code)) == 1


def test_passes_a_statement_of_django_that_something_undoes(run: Run) -> None:
    for statement in (
        "try:\n    pay.save()\nexcept DjangoError:\n    transaction.savepoint_rollback(sid)\n    raise",
        "with span('x'):\n    with transaction.atomic(using='x'):\n        pay.save()",
    ):
        code = attempt("return Pay.objects.get(key=key)", statement, "DjangoError")
        assert lines(run, "dead-session", dead(code, ATOMIC)) == [], statement


def test_knows_a_row_of_django(run: Run) -> None:
    save = attempt("job.save()", "Pay.objects.create(key=key)", "DjangoError")
    for made, reported in {
        "job = Job.objects.get(key=key)": 1,
        "job = Workbook()": 0,
    }.items():
        code = dead(f"{made}\n{save}", ATOMIC)
        assert len(lines(run, "dead-session", code)) == reported, made
    again = attempt("pay.slug = key\npay.save()", "pay.save()", "DjangoError")
    assert len(lines(run, "dead-session", dead(again, ATOMIC))) == 1


@pytest.mark.parametrize(
    ("query", "is_every"),
    [
        # It reads any table, so nobody can write down its columns.
        ("f'SELECT {table}.* FROM ({found}) {table}'", False),
        ("f'SELECT {table}.* FROM {table} JOIN visits v ON true'", False),
        ("f'SELECT {alias}.* FROM users {alias}'", True),
    ],
)
def test_reads_a_star_of_a_table_that_the_code_puts_there(
    run: Run, query: str, is_every: bool
) -> None:
    assert lines(run, "select-columns", f"db.execute({query})\n") == [1] * is_every
