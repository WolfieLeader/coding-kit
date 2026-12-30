"""One line in the log for each request, a deadline, and an answer that tells no secret."""

import asyncio
import time
from uuid import uuid4

import structlog
from starlette.middleware.body_limit import RequestBodyLimitMiddleware
from starlette.responses import JSONResponse
from starlette.types import ASGIApp, Message, Receive, Scope, Send

logger = structlog.get_logger()


def _is_from_body_limit(error: BaseException | None) -> bool:
    """Say whether Starlette's body limit raised this.

    A streaming answer puts it in a task group, and Starlette can raise a RuntimeError from it.
    """
    if isinstance(error, ExceptionGroup):
        return all(map(_is_from_body_limit, error.exceptions))
    return error is not None and (
        type(error).__module__ == RequestBodyLimitMiddleware.__module__
        or _is_from_body_limit(error.__cause__)
    )


class Guard:
    """Goes around the whole app, so it also sees what a route or a middleware raises.

    Add it last: the last one that is added goes around the others.
    """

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
        in_deadline = False
        deadline = asyncio.timeout(self.seconds)

        async def watch(message: Message) -> None:
            nonlocal status
            if message["type"] == "http.response.start":
                headers = message.get("headers", ())
                message = {
                    **message,
                    "headers": [*headers, (b"x-request-id", request_id.encode())],
                }
            await send(message)
            if message["type"] == "http.response.start":
                status = message["status"]
            elif (
                in_deadline
                and not deadline.expired()
                and message["type"] == "http.response.body"
                and not message.get("more_body", False)
            ):
                # The response is out; let BackgroundTasks finish without hitting the request deadline.
                deadline.reschedule(None)

        async def fail(code: int, detail: str) -> None:
            answer = {"detail": detail, "request_id": request_id}
            await JSONResponse(answer, status_code=code)(scope, receive, watch)

        try:
            async with deadline:
                in_deadline = True
                try:
                    await self.app(scope, receive, watch)
                finally:
                    in_deadline = False
        except Exception as error:
            if status == 413 and _is_from_body_limit(error):
                return  # The body limit sent its whole answer, and only stops the route.
            # The caller learns the request's id, and the log has the rest under it.
            logger.exception("request_failed", late=deadline.expired())
            if status:
                raise  # Half an answer is out, so the server has to cut it off.
            if deadline.expired():
                await fail(504, "The answer took too long.")
            else:
                await fail(500, "Something went wrong.")
        finally:
            try:
                milliseconds = round((time.perf_counter() - began) * 1000, 1)
                logger.info("request", status=status, milliseconds=milliseconds)
            finally:
                structlog.contextvars.clear_contextvars()
