# A Rust service: build a release binary, ship it alone on a distroless base as a numeric non-root user.
# Copy it next to Cargo.toml as Dockerfile, with rust.Dockerfile.dockerignore as .dockerignore, and set
# the binary name. Renovate or Dependabot moves the tags and digests (docs: kits/docker/README.md).
# Official Docker Hub library/rust tags lag minor releases by a few days; bump 1.100.1-trixie to
# 1.101.0-trixie once its official digest publishes.
FROM rust:1.100.1-trixie@sha256:d8efef4176c256ac3b3a94cb964ce570e37906df5a818b4e8a0993a886b5932f AS build
WORKDIR /src
COPY Cargo.toml Cargo.lock ./
COPY src ./src
RUN --mount=type=cache,target=/usr/local/cargo/registry \
    --mount=type=cache,target=/usr/local/cargo/git \
    --mount=type=cache,target=/src/target \
    cargo build --release --locked \
    && cp /src/target/release/app /out-app

FROM gcr.io/distroless/cc-debian13:nonroot@sha256:147226966a55b5d45e282d5c504872f2b0abcc2ef2a3a7eba44f8e175f872bdd
ENV TZ=UTC
COPY --from=build /out-app /app
USER 65532:65532
ENTRYPOINT ["/app"]
