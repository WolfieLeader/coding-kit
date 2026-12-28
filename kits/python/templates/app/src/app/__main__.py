"""Starts the server: `python -m app`."""

import uvicorn

from app.main import create_app
from app.settings import Settings

# The slowest answer still leaves before the process stops. Give the process longer than this
# before it is killed: Kubernetes waits terminationGracePeriodSeconds, 30 by default.
DRAIN_SECONDS = 5


def main() -> None:
    settings = Settings()
    uvicorn.run(
        create_app(settings),
        host=settings.host,
        port=settings.port,
        access_log=False,  # Guard writes one line for each request.
        log_config=None,
        server_header=False,
        timeout_graceful_shutdown=int(settings.request_seconds) + DRAIN_SECONDS,
        timeout_keep_alive=5,
    )


if __name__ == "__main__":
    main()
