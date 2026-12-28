# stop-signal

Handle `SIGTERM` wherever you handle `SIGINT`.

**Severity:** 🟡 Medium · **Stack:** Services · **Runs:** Outside tests

## Why

Docker, Kubernetes and systemd send `SIGTERM`, not Ctrl+C. A service that handles only `SIGINT` is killed in the middle of its requests on every deploy.

## ❌ Bad

```python
import signal


def install(stop):
    signal.signal(signal.SIGINT, stop)
```

```python
import asyncio
import signal


async def serve(stop: asyncio.Event) -> None:
    asyncio.get_running_loop().add_signal_handler(signal.SIGINT, stop.set)
    await stop.wait()
```

## ✅ Good

```python
import signal


def install(stop):
    for one in (signal.SIGINT, signal.SIGTERM):
        signal.signal(one, stop)
```

```python
import signal


def leave_it_to_the_parent():
    signal.signal(signal.SIGINT, signal.SIG_IGN)
```

## Details

Reports the first `signal.signal()` or `add_signal_handler()` for `SIGINT` in a file that handles no `SIGTERM`. The signal can come from a list that a loop goes over. A `SIGTERM` that the file only sends, `os.kill(child, signal.SIGTERM)`, handles nothing.

`SIG_IGN`, `SIG_DFL` and `default_int_handler` stop nothing, so they pass. The rule reads one file at a time: register both signals in one place, which is also easier to read.

A command that a person runs in a terminal may need only Ctrl+C. Turn the rule off for it with `--allow stop-signal`, or give both signals the same handler.
