# guessable-token

Make a token with `secrets`, and not with `random`.

**Severity:** 🟠 High · **Stack:** Security · **Runs:** Outside tests

## Why

`random` is a formula. Whoever sees enough of its numbers can work out the next ones, and so the next reset link.

## ❌ Bad

```python
import random
import string


def reset_token() -> str:
    return "".join(random.choice(string.ascii_letters) for _ in range(32))
```

```python
import random


def invite(user: dict[str, str]) -> None:
    code = random.randint(100000, 999999)
    user["otp"] = str(code)
```

## ✅ Good

```python
import secrets


def reset_token() -> str:
    return secrets.token_urlsafe()
```

```python
import random


def wait(seconds: float) -> float:
    return seconds * (1 + random.random())
```

## Details

Reports a number of `random`, or of a `random.Random(...)`, that ends up under a name nobody may guess: a token, a password, a secret, a key such as `api_key` or `signing_key`, a one-time code, a nonce or a session ID. The name can be a variable, an attribute, a key of a `dict`, an argument, or the function that returns it. The rule follows the number through the variables of a function, and through a function of the same file that returns it, such as `random_string()`.

It leaves out `random.SystemRandom`, which is secure, and one item that is picked from a list: `token = random.choice(tokens)` makes no new secret. It doesn't follow a value into another file, and doesn't know NumPy's generators.

Ruff's `S311` reports every use of `random`, also for a wait or a sample, so the Python kit turns it off.
