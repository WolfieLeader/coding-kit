# A Python service with uv: install Python and the locked packages, then ship the two on a distroless
# glibc base as a numeric non-root user. Copy it next to pyproject.toml as Dockerfile, with
# python.Dockerfile.dockerignore as .dockerignore, and set the module to run. The steps follow
# https://docs.astral.sh/uv/guides/integration/docker/.
FROM ghcr.io/astral-sh/uv:0.14.0-trixie-slim@sha256:0b87012c8205662b20c0bd21ac93d06455e7b1d44a2c9a07ff41c02c397ce7c8 AS build
ENV UV_COMPILE_BYTECODE=1 UV_LINK_MODE=copy UV_PYTHON_INSTALL_DIR=/python UV_PYTHON_PREFERENCE=only-managed
RUN uv python install 3.15.3
WORKDIR /app
COPY pyproject.toml uv.lock ./
RUN --mount=type=cache,id=uv,target=/root/.cache/uv \
    uv sync --python 3.15.3 --locked --no-dev --no-install-project
COPY . .
# Not editable: the environment holds the service itself, so nothing else of the project is shipped.
RUN --mount=type=cache,id=uv,target=/root/.cache/uv \
    uv sync --python 3.15.3 --locked --no-dev --no-editable

FROM gcr.io/distroless/cc-debian13:nonroot@sha256:147226966a55b5d45e282d5c504872f2b0abcc2ef2a3a7eba44f8e175f872bdd
ENV TZ=UTC PYTHONUNBUFFERED=1
COPY --from=build /python /python
COPY --from=build /app/.venv /app/.venv
USER 65532:65532
ENTRYPOINT ["/app/.venv/bin/python", "-m", "app"]
