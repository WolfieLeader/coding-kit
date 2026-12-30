"""Starts the server: `python -m app`."""

import math

import uvicorn

from app.main import create_app
from app.settings import Settings

# The slowest answer still leaves before the process stops. Give the process longer than this
# before it is killed: Kubernetes waits terminationGracePeriodSeconds, 30 by default.
DRAIN_SECONDS = 5
# Longer than the 60 seconds of a load balancer (AWS ALB, nginx). It answers 502 when it sends a
# request on a connection that this server just closed.
KEEP_ALIVE_SECONDS = 75


def main() -> None:
    # Uvicorn has no time limit for a request's header, so a client that sends half of one holds its
    # connection. In public, run it behind a reverse proxy that reads the whole header first.
    settings = Settings()
    uvicorn.run(
        create_app(settings),
        host=settings.host,
        port=settings.port,
        access_log=False,  # Guard writes one line for each request.
        log_config=None,
        server_header=False,
        timeout_graceful_shutdown=math.ceil(settings.request_seconds) + DRAIN_SECONDS,
        timeout_keep_alive=KEEP_ALIVE_SECONDS,
    )


if __name__ == "__main__":
    main()
