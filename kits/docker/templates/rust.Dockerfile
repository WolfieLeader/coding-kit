# A Rust service: build a release binary, ship it alone on a distroless base as a numeric non-root user.
# Copy it next to Cargo.toml as Dockerfile, with rust.Dockerfile.dockerignore as .dockerignore, and set
# the binary name. Renovate or Dependabot moves the tags and digests (docs: kits/docker/README.md).
FROM rust:1.101.0-trixie@sha256:5acc77a1b13f4770295cabb9bec92ad15fea1f773af2e468a26af954b2fb31be AS build
WORKDIR /src
COPY Cargo.toml Cargo.lock ./
COPY src ./src
# Every project that copies this file shares /src/target on one builder. Cargo compares times, so without
# `touch` it can take the binary of another project or commit for this one. `locked` lets one build in at a time.
RUN --mount=type=cache,target=/usr/local/cargo/registry \
    --mount=type=cache,target=/usr/local/cargo/git \
    --mount=type=cache,target=/src/target,sharing=locked \
    find . -path ./target -prune -o -type f -exec touch {} + \
    && cargo build --release --locked \
    && cp /src/target/release/app /out-app

FROM gcr.io/distroless/cc-debian13:nonroot@sha256:147226966a55b5d45e282d5c504872f2b0abcc2ef2a3a7eba44f8e175f872bdd
ENV TZ=UTC
COPY --from=build /out-app /app
USER 65532:65532
ENTRYPOINT ["/app"]
