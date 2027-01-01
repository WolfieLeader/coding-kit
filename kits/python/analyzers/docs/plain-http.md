# plain-http

Call other machines over `https://` and `wss://`.

**Severity:** 🟠 High · **Stack:** Security · **Runs:** Outside tests

## Why

Everyone between you and the other machine can read and change what goes over `http://`: a Wi-Fi network, a provider, a proxy. That includes the token in the header and the card number in the body.

## ❌ Bad

```python
import httpx


async def charge(client: httpx.AsyncClient, amount: int) -> None:
    await client.post("http://payments.example.com/charge", json={"amount": amount})
```

```python
import requests

PAYMENTS = "http://payments.example.com"


def charge(amount: int) -> None:
    requests.post(f"{PAYMENTS}/charge", json={"amount": amount}, timeout=5)
```

## ✅ Good

```python
import httpx


async def charge(client: httpx.AsyncClient, amount: int) -> None:
    await client.post("https://payments.example.com/charge", json={"amount": amount})
```

```python
import requests


def is_up() -> bool:
    return requests.get("http://localhost:8080/health", timeout=1).ok
```

## Details

Reads an address that is written in the code, whole or up to the end of its host, and goes into a call of `requests`, `httpx`, `aiohttp`, `urllib`, `urllib3`, `websockets` or `websocket`, or of a client that is made with one or is named `client`, `session` or `http`. It follows a variable with one value, a constant of the class (`self.ROOT`), a function of the same file that hands its parameter to such a call (`self._load(url)`), `+`, f-strings, `%`, `.format()` and `urljoin()`, and reports `f"http://{region}.example.com"` too: every name under it is on the internet.

These pass: `localhost`, a name without a dot (`http://billing:8080`), private, link-local and carrier addresses, and names under `.internal`, `.local`, `.svc`, `.test` and the like. So do an address from the config, which is the choice of whoever runs the program, and one that no request goes to, such as an XML namespace.
