# A Rust service: build a release binary, ship it alone on a distroless base as a numeric non-root user.
# Copy it next to Cargo.toml as Dockerfile, with rust.Dockerfile.dockerignore as .dockerignore, and put the
# name of your binary in each of the three places below that say `app`: the id of the target cache, the `rm`
# and the `cp`. Renovate or Dependabot moves the tags and digests (docs: kits/docker/README.md).
FROM rust:1.101.0-trixie@sha256:5acc77a1b13f4770295cabb9bec92ad15fea1f773af2e468a26af954b2fb31be AS build
WORKDIR /src
COPY Cargo.toml Cargo.lock ./
COPY src ./src
# Give each service an id of its own, such as cargo-target-orders. A cache with the same id, or with none, is one
# folder for every project on the builder, and cargo then takes what another one built or generated for this one's.
# Cargo compares times, so `touch` makes it see the files of another commit. `rm` makes a wrong name fail at `cp`,
# which would ship the binary of an earlier build. `locked` lets one build in at a time.
RUN --mount=type=cache,target=/usr/local/cargo/registry \
    --mount=type=cache,target=/usr/local/cargo/git \
    --mount=type=cache,id=cargo-target-app,target=/src/target,sharing=locked \
    find . -path ./target -prune -o -type f -exec touch {} + \
    && rm -f target/release/app \
    && cargo build --release --locked \
    && cp /src/target/release/app /out-app

FROM gcr.io/distroless/cc-debian13:nonroot@sha256:147226966a55b5d45e282d5c504872f2b0abcc2ef2a3a7eba44f8e175f872bdd
ENV TZ=UTC
COPY --from=build /out-app /app
USER 65532:65532
ENTRYPOINT ["/app"]
