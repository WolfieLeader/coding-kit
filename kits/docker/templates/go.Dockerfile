# A Go service: build a static binary, ship it alone on a distroless base as a numeric non-root user.
# Copy it next to go.mod as Dockerfile, with go.Dockerfile.dockerignore as .dockerignore, and set
# the package to build. Renovate or Dependabot moves the tags and digests (docs: kits/docker/README.md).
FROM golang:1.27.5-trixie@sha256:9e90ede802d84ae4c908cea5ebd9751386bd5c925d94e51c45b38844341e4e50 AS build
WORKDIR /src
COPY go.mod go.sum ./
RUN --mount=type=cache,target=/go/pkg/mod go mod download
COPY . .
RUN --mount=type=cache,target=/go/pkg/mod --mount=type=cache,target=/root/.cache/go-build \
    CGO_ENABLED=0 go build -trimpath -ldflags=-s -o /out/app ./cmd/app

FROM gcr.io/distroless/static-debian13:nonroot@sha256:8ce6dd87e9823c5b48dcfb2c8604714ccb351ce59607327bcc4957448da279b5
ENV TZ=UTC
COPY --from=build /out/app /app
USER 65532:65532
ENTRYPOINT ["/app"]
