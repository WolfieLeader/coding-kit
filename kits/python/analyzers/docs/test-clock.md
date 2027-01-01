# test-clock

Don't let a test wait for real time.

**Severity:** ⚪ Low · **Stack:** Tests · **Runs:** Tests only, without integration and end-to-end ones

## Why

A fixed wait is too short on a busy machine, so the test fails at random, and too long on every other one.

## ❌ Bad

```python
# test_cache.py
import time

from cache import Cache


def test_forgets():
    cache = Cache(seconds=1)
    cache.set("a", 1)
    time.sleep(1.1)
    assert cache.is_expired("a")
```

## ✅ Good

```python
# test_cache.py
from cache import Cache


def test_forgets():
    now = 0
    cache = Cache(seconds=1, clock=lambda: now)
    cache.set("a", 1)
    now = 2
    assert cache.is_expired("a")
```

```python
# test_server.py
import time

from server import is_ready


def test_starts():
    end = time.monotonic() + 5
    while time.monotonic() < end and not is_ready():
        time.sleep(0.01)
    assert is_ready()
```

## Details

Reports `time.sleep()` and an awaited `sleep()` of `asyncio`, `anyio` or `trio` in a test, in a fixture, and in a function of a test file that checks something after it. These pass:

- **A sleep of 0**, which lets other work run first.
- **A pause between two looks at a condition.** A loop that looks only at the clock, at its own count or at the row of a table is a fixed wait.
- **A wait that shows that nothing came:** the next check is `assert not calls`, `assert calls == []` or the like, also after a look, `calls = load()`.
- **A wait that shows that nothing changed:** the same check stands before it and after it, or `before = stream.reads` stands right before it and `assert stream.reads == before` after it.
- **A sleep that gets cut off,** in `asyncio.wait_for()` or in `with timeout():`.
- **A stand-in for slow code:** a function that sleeps and then checks nothing.

A file with a clock that runs ahead (`looptime`, or the `MockClock` and `autojump_clock` of `trio`) is left out, and so are files and folders with `integration` or `e2e` in their name, such as `integration_tests`.
