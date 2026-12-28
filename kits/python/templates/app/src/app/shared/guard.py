"""One line in the log for each request, a deadline, and an answer that tells no secret."""

import asyncio
import time
from uuid import uuid4

import structlog
from starlette.responses import JSONResponse
from starlette.types import ASGIApp, Message, Receive, Scope, Send

logger = structlog.get_logger()


class Guard:
    """Goes around the whole app, so it also sees what a route or a middleware raises."""

    def __init__(self, app: ASGIApp, seconds: float) -> None:
        self.app = app
        self.seconds = seconds

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        request_id = uuid4().hex
        structlog.contextvars.clear_contextvars()
        structlog.contextvars.bind_contextvars(
            request_id=request_id, method=scope["method"], path=scope["path"]
        )
        began = time.perf_counter()
        status = 0

        async def watch(message: Message) -> None:
            nonlocal status
            if message["type"] == "http.response.start":
                status = message["status"]
                message["headers"] = [
                    *message["headers"],
                    (b"x-request-id", request_id.encode()),
                ]
            await send(message)

        async def fail(code: int, detail: str) -> None:
            answer = {"detail": detail, "request_id": request_id}
            await JSONResponse(answer, status_code=code)(scope, receive, watch)

        deadline = asyncio.timeout(self.seconds)
        try:
            async with deadline:
                await self.app(scope, receive, watch)
        except Exception:
            # The caller learns the request's id, and the log has the rest under it.
            logger.exception("request_failed", late=deadline.expired())
            if status:
                raise  # Half an answer is out, so the server has to cut it off.
            if deadline.expired():
                await fail(504, "The answer took too long.")
            else:
                await fail(500, "Something went wrong.")
        finally:
            milliseconds = round((time.perf_counter() - began) * 1000, 1)
            logger.info("request", status=status, milliseconds=milliseconds)
