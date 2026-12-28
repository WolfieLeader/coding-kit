"""The service from the outside: what a caller sees, and what the log keeps."""

import asyncio
import io
import json
import sys
from collections.abc import Iterator
from uuid import uuid4

import httpx
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from hypothesis import given
from hypothesis import strategies as st
from pydantic import SecretStr, ValidationError

from app.main import create_app
from app.modules.orders.routes import OrdersClient, orders_client
from app.settings import Settings
from app.shared.logs import redact

SECRET = "hunter2"


@pytest.fixture
def log(monkeypatch: pytest.MonkeyPatch) -> io.StringIO:
    written = io.StringIO()
    monkeypatch.setattr(sys, "stdout", written)
    return written


@pytest.fixture
def app(log: io.StringIO) -> FastAPI:
    app = create_app(Settings(request_seconds=0.2, orders_token=SecretStr(SECRET)))

    @app.get("/broken")
    async def broken() -> None:
        raise RuntimeError(f"connection to {SECRET} failed")

    @app.get("/slow")
    async def slow() -> None:
        await asyncio.sleep(60)

    @app.post("/sign-in")
    async def sign_in(password: int) -> int:
        return password

    return app


@pytest.fixture
def client(app: FastAPI) -> Iterator[TestClient]:
    with TestClient(app) as client:
        yield client


def answer_orders(app: FastAPI, answer: httpx.Response) -> None:
    transport = httpx.MockTransport(lambda _: answer)
    client = httpx.AsyncClient(
        transport=transport, base_url="https://orders.example.com"
    )
    app.dependency_overrides[orders_client] = lambda: OrdersClient(client)


def test_health(client: TestClient) -> None:
    answer = client.get("/healthz")
    assert (answer.status_code, answer.json()) == (200, {"status": "ok"})


def test_an_error_tells_the_caller_only_its_id(
    client: TestClient, log: io.StringIO
) -> None:
    answer = client.get("/broken")
    assert answer.status_code == 500
    assert SECRET not in answer.text
    assert answer.json()["request_id"] == answer.headers["x-request-id"]
    events = [json.loads(line) for line in log.getvalue().splitlines()]
    failed = next(event for event in events if event["event"] == "request_failed")
    assert failed["request_id"] == answer.headers["x-request-id"]
    assert failed["exception"][0]["exc_type"] == "RuntimeError"


def test_a_request_has_a_deadline(client: TestClient) -> None:
    assert client.get("/slow").status_code == 504


def test_a_refused_request_does_not_repeat_what_was_sent(client: TestClient) -> None:
    answer = client.post("/sign-in", params={"password": SECRET})
    assert answer.status_code == 422
    assert answer.json()["detail"][0]["loc"] == ["query", "password"]
    assert SECRET not in answer.text


def test_order(app: FastAPI, client: TestClient) -> None:
    order = {"id": str(uuid4()), "total_cents": 1200}
    answer_orders(app, httpx.Response(200, json=order))
    assert client.get(f"/orders/{order['id']}").json() == order


def test_an_order_that_is_not_there(app: FastAPI, client: TestClient) -> None:
    answer_orders(app, httpx.Response(404))
    assert client.get(f"/orders/{uuid4()}").status_code == 404


def test_a_wrong_setting_stops_the_service(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("APP_PORT", "0")
    with pytest.raises(ValidationError, match="port"):
        Settings()


@given(
    st.recursive(
        st.integers(),
        lambda inner: st.lists(inner) | st.dictionaries(st.text(), inner),
        max_leaves=10,
    )
)
def test_redact_finds_a_secret_however_deep(value: object) -> None:
    kept = json.dumps(
        redact({"order": [value, {"API-Key": SECRET, "api_key": SECRET}]})
    )
    assert SECRET not in kept
