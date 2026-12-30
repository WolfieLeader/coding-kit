"""The service from the outside: what a caller sees, and what the log keeps."""

import asyncio
import io
import json
import logging
import sys
import time
from collections.abc import AsyncGenerator, Iterator
from uuid import uuid4

import httpx
import pytest
import structlog
from fastapi import BackgroundTasks, FastAPI, Request
from fastapi.responses import StreamingResponse
from fastapi.testclient import TestClient
from hypothesis import given
from hypothesis import strategies as st
from pydantic import SecretStr, ValidationError
from starlette.types import Message, Receive, Scope, Send

import app.__main__ as app_main
from app.main import create_app
from app.modules.orders.routes import OrdersClient, orders_client
from app.settings import Settings
from app.shared.guard import Guard
from app.shared.logs import MAX_TEXT, redact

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

    @app.post("/echo")
    async def echo(request: Request) -> dict[str, int]:
        return {"size": len(await request.body())}

    @app.get("/leak")
    async def leak() -> None:
        raise RuntimeError(
            f"GET https://user:{SECRET}@api.example.com/x?api_key={SECRET}&page=1"
            f" Authorization: Bearer {SECRET}"
        )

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
    # A load balancer often asks with HEAD, which FastAPI answers for each GET route since 0.170.
    answer = client.head("/healthz")
    assert (answer.status_code, answer.content) == (200, b"")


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


def test_redact_covers_names_and_scrubs_inline_secrets(
    client: TestClient, log: io.StringIO
) -> None:
    fields = {
        "signing_key": SECRET,
        "encryption_key": SECRET,
        "bearer": SECRET,
        "jwt": SECRET,
        "credit_card": SECRET,
        "card_number": SECRET,
        "cvv": SECRET,
        "ssn": SECRET,
        "userSsn": SECRET,
        "className": "safe-value",
    }
    redacted = redact(fields)
    assert isinstance(redacted, dict)
    assert redacted["className"] == "safe-value"
    assert SECRET not in json.dumps(redacted)

    inline = redact(
        f"Authorization: Bearer {SECRET} "
        f"https://user:{SECRET}@api.example.com/items?token={SECRET}&page=1"
    )
    assert isinstance(inline, str)
    assert SECRET not in inline
    assert "Bearer ***" in inline
    assert "https://user:***@api.example.com/items?token=***&page=1" in inline

    answer = client.get("/leak")
    assert answer.status_code == 500
    assert SECRET not in log.getvalue()
    assert logging.getLogger("httpx2").level == logging.WARNING


@pytest.mark.parametrize(
    ("text", "kept"),
    [
        ("redis://:hunter2@cache:6379/0", "redis://:***@cache:6379/0"),
        ("smtp://me@a.com:hunter2@mail", "smtp://me@a.com:***@mail"),
        ("redis://u:hun@ter2@cache", "redis://u:***@cache"),
        ("/a?next=/b?token=hunter2&c=1", "/a?next=/b?token=***&c=1"),
        ("/a?x&api_key=hunter2#top", "/a?x&api_key=***#top"),
        ("/a?key?=hunter2", "/a?key?=***"),
        ('{"url": "/a?sig=hunter2"}', '{"url": "/a?sig=***"}'),
        ("https://a.com:8080/b?page=2&token=", "https://a.com:8080/b?page=2&token="),
        ("a ratio of 1:2 for a@b.com", "a ratio of 1:2 for a@b.com"),
        # An address inside another one: its marks are written as `%3F`, `%26` and `%3D`.
        ("/a?next=%2Fb%3Ftoken%3Dhunter2", "/a?next=%2Fb%3Ftoken%3D***"),
        (
            "/a?next=/b%3fpage%3d2%26token%3dhunter2&c=1",
            "/a?next=/b%3fpage%3d2%26token%3d***&c=1",
        ),
        ("/a?next=%252Fb%253Ftoken%253Dhunter2", "/a?next=%252Fb%253Ftoken%253D***"),
        ("/a?t%6Fken=hunter2", "/a?t%6Fken=***"),
        ("/a?api%5Fkey=hunter2&b=2", "/a?api%5Fkey=***&b=2"),
        ("/a?token%5B%5D=hunter2", "/a?token%5B%5D=***"),
        ("/a?next=%2Fb%3Fpage%3D2&c=1", "/a?next=%2Fb%3Fpage%3D2&c=1"),
        # An answer of OAuth comes behind `#`, and an old address parts its fields with `;`.
        ("/cb#access_token=hunter2&type=a", "/cb#access_token=***&type=a"),
        ("/cb#state=1&id_token=hunter2", "/cb#state=1&id_token=***"),
        ("/a?b=1;token=hunter2&c=1", "/a?b=1;token=***&c=1"),
        ("/a?next=%2Fcb%23token%3Dhunter2", "/a?next=%2Fcb%23token%3D***"),
        ("/a?next=%2Fcb%3Btoken%3Dhunter2", "/a?next=%2Fcb%3Btoken%3D***"),
        (
            "/a?next=https%3A%2F%2Fu%3Ahunter2%40h%2Fb&c=1",
            "/a?next=https%3A%2F%2Fu%3A***%40h%2Fb&c=1",
        ),
        ("/a?next=redis%3a//%3Ahun%40ter2%40h", "/a?next=redis%3a//%3A***%40h"),
        (
            "/a?next=https%253A%252F%252Fu%253Ahun%25252Fter2%2540h",
            "/a?next=https%253A%252F%252Fu%253A***%2540h",
        ),
        (
            "/a?next=https%3A%2F%2Fa.com%3A8080%2Fb&by=me%40a.com",
            "/a?next=https%3A%2F%2Fa.com%3A8080%2Fb&by=me%40a.com",
        ),
    ],
)
def test_redact_reads_an_address(text: str, kept: str) -> None:
    assert redact(text) == kept


@pytest.mark.parametrize(
    "secret",
    [
        "Bearer hunter2",
        "https://a.com?token=hunter2",
        "redis://:hunter2@a",
        "redis%3A%2F%2F%3Ahunter2%40a",
    ],
)
def test_redact_cuts_a_long_text_and_leaks_no_half_of_a_secret(secret: str) -> None:
    # The end of the text falls on each letter of the secret in turn.
    for at in range(len(secret) + 1):
        text = " " * (MAX_TEXT - at) + secret + "x" * 100
        kept = redact(text)
        assert isinstance(kept, str)
        assert len(kept) < MAX_TEXT + 100
        assert "hun" not in kept


@pytest.mark.parametrize(
    "text",
    [
        "?key" * 1_501,
        "%3Fkey" * 10_000,
        "%26token%3D" * 5_000,
        "%25" * 21_000,
        "%252525" * 9_000,
        "?%6B" * 16_000,
        "?" + "%6B" * 21_000,
        "&token" * 1_001,
        "?key" * 16_000,
        "?" * 64_000,
        "?key=" * 12_800,
        "?page=" * 10_667,
        "a" * 64_000,
        "a://" * 16_000,
        "://a:" * 12_800,
        "://" + "a:" * 32_000,
        "Bearer " * 9_143,
        "Bearer" + " " * 64_000,
        "#" * 64_000,
        "#token;" * 9_000,
        "%23token%3B" * 6_000,
        "%3A%2F%2Fa%3A" * 5_000,
        "%3A%2F%2F" + "a%3A" * 16_000,
        "%3A%2F%2Fa%3A" + "%40" * 21_000 + "/",
        "%3A//%253A//%25253A//" * 3_000,
    ],
    ids=lambda text: f"{text[:8]}-{len(text)}",
)
def test_redact_takes_no_longer_than_the_text_is(text: str) -> None:
    # The fastest of three, so that a busy computer fails nothing.
    took: list[float] = []
    for _ in range(3):
        began = time.perf_counter()
        redact(text)
        took.append(time.perf_counter() - began)
    assert min(took) < 0.02


def test_request_body_limit_returns_413_without_error_log(
    capsys: pytest.CaptureFixture[str],
) -> None:
    settings = Settings(request_seconds=0.5, max_body_size=16)
    assert Settings().max_body_size > 0
    limited = create_app(settings)

    @limited.post("/echo")
    async def echo(request: Request) -> dict[str, int]:
        return {"size": len(await request.body())}

    @limited.post("/noop")
    async def noop() -> dict[str, str]:
        return {"status": "ok"}

    with TestClient(limited) as limited_client:
        over = b"x" * 32
        answers = [
            limited_client.post("/echo", content=over),
            limited_client.post("/noop", content=over),
            # In pieces, and so without a Content-Length.
            limited_client.post("/echo", content=iter([over, over])),
        ]
    assert [answer.status_code for answer in answers] == [413, 413, 413]
    events = [json.loads(line) for line in capsys.readouterr().out.splitlines()]
    assert not any(event["event"] == "request_failed" for event in events)
    logged = [event for event in events if event["event"] == "request"]
    assert [event["status"] for event in logged] == [413, 413, 413]
    ids = [answer.headers["x-request-id"] for answer in answers]
    assert [event["request_id"] for event in logged] == ids


def test_a_streaming_route_answers_an_oversized_body_without_an_error_log(
    capsys: pytest.CaptureFixture[str],
) -> None:
    limited = create_app(Settings(request_seconds=0.5, max_body_size=16))

    async def pieces() -> AsyncGenerator[bytes]:
        yield b"a"

    async def breaks() -> AsyncGenerator[bytes]:
        yield b"a"
        raise RuntimeError("no")

    @limited.post("/stream")
    async def stream() -> StreamingResponse:
        return StreamingResponse(pieces())

    @limited.post("/breaks")
    async def broken() -> StreamingResponse:
        return StreamingResponse(breaks())

    with TestClient(limited, raise_server_exceptions=False) as limited_client:
        answer = limited_client.post("/stream", content=b"x" * 32)
        assert answer.status_code == 413
        events = [json.loads(line) for line in capsys.readouterr().out.splitlines()]
        assert [event["event"] for event in events if "status" in event] == ["request"]
        assert not any(event["event"] == "request_failed" for event in events)
        logged = next(event for event in events if event["event"] == "request")
        assert logged["status"] == 413
        assert logged["request_id"] == answer.headers["x-request-id"]

        # A stream that breaks for its own reason is still an error.
        limited_client.post("/breaks", content=b"x")
    events = [json.loads(line) for line in capsys.readouterr().out.splitlines()]
    assert any(event["event"] == "request_failed" for event in events)


@pytest.mark.parametrize("path", ["/fails", "/hangs"])
def test_a_failure_on_an_oversized_body_logs_what_the_caller_got(
    path: str, capsys: pytest.CaptureFixture[str]
) -> None:
    limited = create_app(Settings(request_seconds=0.1, max_body_size=16))

    @limited.post("/fails")
    async def fails() -> None:
        raise RuntimeError("no")

    @limited.post("/hangs")
    async def hangs() -> None:
        await asyncio.sleep(60)

    with TestClient(limited) as limited_client:
        answer = limited_client.post(path, content=b"x" * 32)
    assert answer.status_code >= 400
    events = [json.loads(line) for line in capsys.readouterr().out.splitlines()]
    logged = next(event for event in events if event["event"] == "request")
    assert logged["status"] == answer.status_code
    assert logged["request_id"] == answer.headers["x-request-id"]


def test_an_answer_that_a_late_request_still_sends_goes_out() -> None:
    sent: list[Message] = []

    async def late(_scope: Scope, _receive: Receive, send: Send) -> None:
        try:
            await asyncio.sleep(60)
        except asyncio.CancelledError:
            await send({"type": "http.response.start", "status": 503})
            await send({"type": "http.response.body", "body": b""})

    async def receive() -> Message:
        return {"type": "http.request", "body": b"", "more_body": False}

    async def send(message: Message) -> None:
        sent.append(message)

    scope: Scope = {"type": "http", "method": "GET", "path": "/late"}
    asyncio.run(Guard(late, seconds=0.01)(scope, receive, send))
    assert [message["type"] for message in sent] == [
        "http.response.start",
        "http.response.body",
    ]


def test_guard_clears_contextvars_and_handles_missing_headers(
    client: TestClient,
) -> None:
    assert client.get("/healthz").status_code == 200
    assert structlog.contextvars.get_contextvars() == {}
    assert client.get("/broken").status_code == 500
    assert structlog.contextvars.get_contextvars() == {}

    sent: list[Message] = []

    async def bare_app(_scope: Scope, _receive: Receive, send: Send) -> None:
        await send({"type": "http.response.start", "status": 204})
        await send({"type": "http.response.body", "body": b""})

    async def receive() -> Message:
        return {"type": "http.request", "body": b"", "more_body": False}

    async def send(message: Message) -> None:
        sent.append(message)

    scope: Scope = {"type": "http", "method": "GET", "path": "/bare"}
    asyncio.run(Guard(bare_app, seconds=1)(scope, receive, send))
    assert sent[0]["status"] == 204
    assert any(name == b"x-request-id" for name, _ in sent[0]["headers"])


def test_background_tasks_run_after_deadline_disarms(
    capsys: pytest.CaptureFixture[str],
) -> None:
    ran = False

    async def finish_later() -> None:
        nonlocal ran
        await asyncio.sleep(0.25)
        ran = True

    timed = create_app(Settings(request_seconds=0.15))

    @timed.get("/bg")
    async def with_bg(tasks: BackgroundTasks) -> dict[str, str]:
        tasks.add_task(finish_later)
        return {"status": "ok"}

    with TestClient(timed) as timed_client:
        assert timed_client.get("/bg").status_code == 200
    assert ran
    events = [json.loads(line) for line in capsys.readouterr().out.splitlines()]
    assert not any(event["event"] == "request_failed" for event in events)
    statuses = [event["status"] for event in events if event["event"] == "request"]
    assert statuses == [200]


def test_graceful_shutdown_rounds_request_seconds_up(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    seen: dict[str, object] = {}

    def fake_run(_app: object, **kwargs: object) -> None:
        seen.update(kwargs)

    monkeypatch.setenv("APP_REQUEST_SECONDS", "0.2")
    monkeypatch.setattr(app_main.uvicorn, "run", fake_run)
    app_main.main()
    assert seen["timeout_graceful_shutdown"] == 1 + app_main.DRAIN_SECONDS
