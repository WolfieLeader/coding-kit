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
| SQLAlchemy, SQLModel | A failed `flush` or `commit` leaves the session dead on every database, [until `rollback()`](https://docs.sqlalchemy.org/en/21/faq/sessions.html#this-session-s-transaction-has-been-rolled-back-due-to-a-previous-exception-during-flush-or-similar). After a failed `execute`, PostgreSQL refuses the next statement and the others take it, so a file that names SQLite, MySQL, SQL Server or Oracle passes there |
| psycopg | Always, unless the file sets autocommit |
| asyncpg | Inside `with conn.transaction():`. Elsewhere each statement is a transaction of its own |
| Django | [Inside `atomic()`](https://docs.djangoproject.com/en/stable/topics/db/transactions/#django.db.transaction.atomic), as a `with` around the `try` or on the function. The file doesn't show `ATOMIC_REQUESTS`, so that passes |
| `sqlite3`, MySQL drivers and others | ✅ passes: the error undoes only its statement |

| In the handler | Verdict |
| --- | --- |
| A query, a `get` or a `flush` on the session, and a `commit` after a failed flush | 🛑 reported |
| `Payments(session).get_by_key(key)`, also through a name, and `get_by_key(session, key)` of another file | 🛑 reported |
| `self.by_key(key)` or `by_key(session, key)`, when that function of the file runs on the session | 🛑 reported |
| `rollback()`, `close()` or `execute("ROLLBACK TO SAVEPOINT one")` before that, in the handler or in a function of the file | ✅ passes |
| `handle_error(session, error)` of another file before that | ✅ passes: it may roll back |
| Another session, or a `repository` that the function doesn't build from this one | ✅ passes |
| `raise`, a log line, `session.add()` or `session.expunge()` | ✅ passes: nothing runs |

**In the `try`,** `begin_nested()`, `atomic()`, `savepoint()`, `with session.begin():`, `with Session() as session:` or a `rollback()` passes, and so does `get_or_create()` of Django, which has a savepoint of its own. So do statements on two sessions, because nobody can say which one failed.

**It misses** these, so look for them in a review:

- an error that is caught in another way: `except Exception` with an `isinstance`, or `contextlib.suppress(IntegrityError)`
- `SerializationFailure` and `DeadlockDetected`, which also end the transaction
- a transaction of asyncpg that begins with `await tr.start()`
- a statement beside a `begin_nested()` that holds another one
- what runs after the handler, such as the next turn of a loop
- a call in the `try` that gets the session, `add_payment(session, payment)`, because it may roll back before it raises

Files of tests are left out.
