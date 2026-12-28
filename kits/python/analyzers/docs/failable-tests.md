# failable-tests

Write a test that can fail.

**Severity:** 🟡 Medium · **Stack:** Tests · **Runs:** Tests only

## Why

A test that checks nothing, or only what is always true, stays green when the code breaks. It costs time and says the code works.

## ❌ Bad

```python
# test_orders.py
from orders import add


def test_adds_an_order():
    add("book")
    assert True
```

```python
# test_orders.py
from orders import DEFAULT_LIMIT


def test_has_a_limit():
    assert DEFAULT_LIMIT == 10
```

## ✅ Good

```python
# test_orders.py
from orders import add


def test_adds_an_order():
    assert add("book") == 1
```

```python
# test_orders.py
import pytest

from orders import add


def test_refuses_an_order_without_a_name():
    with pytest.raises(ValueError):
        add("")
```

## Details

Reports a test without a check that can fail, in three forms:

- **It runs no code:** `pass`, or only a docstring.
- **Its assertions are always true:** `assert True`, `assert 1 == 1`, `assert x == x` and `assert DEFAULT_PORT == 8080`. The report stands on the test, and Ruff's `PLR0124` and `PLR0133` on a comparison itself. The number of an enum, `Status.PAID == 2`, is left alone: others store or send it.
- **A pause stands where the check should be:** `open_shop()`, and then `time.sleep(1)`.

One check that can fail is enough.

These count as a check: an `assert`, a `raise`, a call whose name says that it checks (`pytest.raises`, `assert_called_once`, `raise_for_status`, `expect`, `check_user`, `wait_for`), `check=True`, a function of the same file that checks, and one that is imported from a module for tests, such as `tests.cases` or `.helpers`.

A test is a function named `test…` in a file that pytest collects, or a method of a class for tests. A fixture with such a name is none, and a skipped test is left alone.

A test that only runs code passes, because it shows that the code doesn't raise. On public code most of these do so on purpose, `test_ignores_an_unknown_id`, and nothing in the code says which ones forgot the check. Assert something it gives back when you can.
