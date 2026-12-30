"""Puts the service together: the logs, the HTTP client, the guard and the routes."""

from collections.abc import AsyncGenerator, Mapping
from contextlib import asynccontextmanager

import httpx
import structlog
from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.middleware.body_limit import RequestBodyLimitMiddleware

from app.modules.orders.routes import OrdersClient
from app.modules.orders.routes import router as orders
from app.settings import Settings
from app.shared.guard import Guard
from app.shared.logs import configure

logger = structlog.get_logger()


def create_app(settings: Settings) -> FastAPI:
    configure(settings.log_level)

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncGenerator[Mapping[str, object]]:
        token = settings.orders_token.get_secret_value()
        async with httpx.AsyncClient(
            base_url=str(settings.orders_url),
            headers={"Authorization": f"Bearer {token}"} if token else {},
            timeout=settings.call_seconds,
        ) as client:
            logger.info("started", routes=len(app.routes))
            # A request reads this as request.state.orders.
            yield {"orders": OrdersClient(client)}
        logger.info("stopped")

    app = FastAPI(title="app", lifespan=lifespan)
    # FastAPI's own `max_body_size` goes around Guard, so its 413 would have no request ID.
    app.add_middleware(RequestBodyLimitMiddleware, max_body_size=settings.max_body_size)
    app.add_middleware(Guard, seconds=settings.request_seconds)
    app.add_exception_handler(RequestValidationError, refuse)
    app.include_router(orders)

    @app.get("/healthz")
    async def health() -> dict[str, str]:
        return {"status": "ok"}

    return app


async def refuse(_: Request, error: Exception) -> JSONResponse:
    """Say what is wrong with a request, without FastAPI's copy of what was sent.

    The copy can hold a password, and an answer ends up in logs and screenshots.
    """
    found = error.errors() if isinstance(error, RequestValidationError) else ()
    problems = [{key: one[key] for key in ("loc", "msg", "type")} for one in found]
    return JSONResponse({"detail": problems}, status_code=422)
