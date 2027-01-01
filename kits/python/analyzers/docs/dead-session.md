# dead-session

After a failed statement, roll back before you use the session again.

**Severity:** 🟡 Medium · **Stack:** Databases · **Runs:** Outside tests

## Why

Two requests insert the same key, and the second one catches the `IntegrityError` to return the row of the first. But the error also ended its transaction, so that query fails too: with `PendingRollbackError` in SQLAlchemy, "current transaction is aborted" in PostgreSQL, and `TransactionManagementError` in Django. The code that should save the day never works, and a test that fakes the query doesn't show it.

## ❌ Bad

```python
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.payments import Payment, PaymentRepository


async def add(session: AsyncSession, payment: Payment) -> Payment:
    repository = PaymentRepository(session)
    try:
        session.add(payment)
        await session.flush()
    except IntegrityError:
        return await repository.get_by_key(payment.key)
    return payment
```

```python
from django.db import IntegrityError, transaction

from app.models import Payment


@transaction.atomic
def add(key: str) -> Payment:
    try:
        return Payment.objects.create(key=key)
    except IntegrityError:
        return Payment.objects.get(key=key)
```

## ✅ Good

A savepoint around the statement keeps the rest of the transaction:

```python
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.payments import Payment, PaymentRepository


async def add(session: AsyncSession, payment: Payment) -> Payment:
    repository = PaymentRepository(session)
    try:
        async with session.begin_nested():
            session.add(payment)
    except IntegrityError:
        return await repository.get_by_key(payment.key)
    return payment
```

```python
from django.db import IntegrityError, transaction

from app.models import Payment


@transaction.atomic
def add(key: str) -> Payment:
    try:
        with transaction.atomic():
            return Payment.objects.create(key=key)
    except IntegrityError:
        return Payment.objects.get(key=key)
```

`await session.rollback()` first in the handler works too. It also undoes everything else that the transaction did.

## Details

The rule reports the first place in a handler that runs on the session, when the handler catches a database error such as `IntegrityError`, `UniqueViolation`, `DBAPIError` or `SQLAlchemyError`, and a statement in its `try` ran on the same session.

| The error comes from | When its transaction is dead |
| --- | --- |
| SQLAlchemy, SQLModel | A failed `flush` or `commit` leaves the session dead on every database, [until `rollback()`](https://docs.sqlalchemy.org/en/21/faq/sessions.html#this-session-s-transaction-has-been-rolled-back-due-to-a-previous-exception-during-flush-or-similar). After a failed `execute`, PostgreSQL refuses the next statement and the others take it, so this passes in a file that opens SQLite, MySQL, SQL Server or Oracle with `create_engine`, or asks `engine.dialect.name == "sqlite"`. A word alone says nothing: `price_source = "oracle"` |
| psycopg | Always, unless the code sets autocommit on this connection, or on the engine that it comes from. That of another connection doesn't count |
| asyncpg | Inside `with conn.transaction():`. Elsewhere each statement is a transaction of its own |
| Django | [Inside `atomic()`](https://docs.djangoproject.com/en/stable/topics/db/transactions/#django.db.transaction.atomic), as a `with` around the `try` or on the function. The file doesn't show `ATOMIC_REQUESTS`, so that passes |
| `sqlite3`, MySQL drivers and others | ✅ passes: the error undoes only its statement |

| In the handler | Verdict |
| --- | --- |
| A query, a `get` or a `flush` on the session, and a `commit` after a failed flush | 🛑 reported |
| `Payments(session).get_by_key(key)`, also through a name, and `get_by_key(session, key)` of another file | 🛑 reported |
| `self.by_key(key)` or `by_key(session, key)`, when that function of the file runs on the session | 🛑 reported |
| `metrics.rollback_count.inc()`, `log_rollback(key)` or `other.rollback()` before that | 🛑 reported: this session stays dead |
| `rollback()`, `close()` or `execute("ROLLBACK TO SAVEPOINT one")` of the same session before that, in the handler or in a function of the file | ✅ passes |
| `handle_error(session, error)` of another file before that | ✅ passes: it may roll back |
| Another session, or a `repository` that the function doesn't build from this one | ✅ passes |
| `raise`, a log line, `session.add()` or `session.expunge()` | ✅ passes: nothing runs |

**In the `try`,** a statement passes when something around it takes the error back: a `with` of `begin_nested()`, `atomic()`, `savepoint()`, `session.begin()` or `Session() as session`, or an inner `try` whose handler rolls back. What only stands beside it doesn't count, such as a `close()` after the `commit()` or a `begin_nested()` without `with`. `get_or_create()` of Django has a savepoint of its own. Statements on two sessions pass too, because nobody can say which one failed.

**It misses** these, so look for them in a review:

- an error that is caught in another way: `except Exception` with an `isinstance`, or `contextlib.suppress(IntegrityError)`
- `SerializationFailure` and `DeadlockDetected`, which also end the transaction
- a transaction of asyncpg that begins with `await tr.start()`
- a `commit()` after a `begin_nested()` that holds all that was added: only a deferred constraint fails there
- what runs after the handler, such as the next turn of a loop
- a call in the `try` that gets the session, `add_payment(session, payment)`, because it may roll back before it raises

Files of tests are left out.
