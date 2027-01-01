# Docker rules

Each check of [`check-docker.ts`](scripts/check-docker.ts): why it's there, what it reports, and what to write instead. [Other tools' rules](#rules-of-other-tools) are at the end.

`go test ./kits/docker/` runs every example. hadolint and BuildKit accept the bad ones, so only this script catches them.

## pinned-image

**Severity:** 🟠 High

A tag moves when its publisher pushes again, so the same Dockerfile builds other code tomorrow. A digest names one image for good, also beside `latest`, and the tag says which release it is.

BuildKit reads the `# syntax=` image even after a leading UTF-8 byte order mark. Pin that image too.

❌ The image has no digest:

```dockerfile
FROM gcr.io/distroless/static-debian13:nonroot
COPY server /server
USER 65532:65532
ENTRYPOINT ["/server"]
```

❌ An image that `COPY` pulls counts too:

```dockerfile
FROM gcr.io/distroless/static-debian13:nonroot@sha256:0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef
COPY --from=busybox:1.37.0 /bin/wget /wget
USER 65532:65532
ENTRYPOINT ["/wget"]
```

✅ Give it a tag and a digest:

```dockerfile
FROM gcr.io/distroless/static-debian13:nonroot@sha256:0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef
COPY server /server
USER 65532:65532
ENTRYPOINT ["/server"]
```

## final-user

**Severity:** 🟠 High

A container runs as root unless its image says otherwise. Kubernetes can't check a user's name, so with `runAsNonRoot` it only starts a numeric one. A Compose service that builds the Dockerfile and sets `user: root` undoes the `USER`, so it counts too.

❌ No `USER`, so it runs as root:

```dockerfile
FROM debian:13.2-slim@sha256:0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef
COPY server /server
ENTRYPOINT ["/server"]
```

❌ Kubernetes refuses a name:

```dockerfile
FROM debian:13.2-slim@sha256:0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef
COPY server /server
USER nobody
ENTRYPOINT ["/server"]
```

✅ A number that isn't 0:

```dockerfile
FROM debian:13.2-slim@sha256:0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef
COPY server /server
USER 65532:65532
ENTRYPOINT ["/server"]
```

## dockerignore

**Severity:** 🔴 Critical

With no ignore file—or one that does not exclude `.git` and `.env`—the whole folder goes to the build. `COPY . .` then puts `.env` and `.git` in the image. A file that many builds read is reported once.

❌ Nothing keeps `.env` out:

```dockerfile
FROM gcr.io/distroless/nodejs26-debian13:nonroot@sha256:0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef
WORKDIR /app
COPY . .
USER 65532:65532
CMD ["server.js"]
```

✅ Leave everything out, then name what goes in:

```dockerfile
# Dockerfile
FROM gcr.io/distroless/nodejs26-debian13:nonroot@sha256:0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef
WORKDIR /app
COPY . .
USER 65532:65532
CMD ["server.js"]
# .dockerignore
*
!server.js
```

## inline-suppression

**Severity:** 🟠 High

BuildKit v0.35.2 honors per-instruction `# check=skip=` comments even when `BUILDKIT_DOCKERFILE_CHECK` is passed on the command line, and `# hadolint` pragmas suppress checks per line. Forbidding both outside heredoc bodies keeps policy centralized and reviewable.

❌ Suppresses BuildKit checks on the next instruction:

```dockerfile
FROM gcr.io/distroless/static-debian13:nonroot@sha256:0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef
# check=skip=SecretsUsedInArgOrEnv
COPY server /server
USER 65532:65532
ENTRYPOINT ["/server"]
```

❌ Suppresses hadolint inline:

```dockerfile
FROM gcr.io/distroless/static-debian13:nonroot@sha256:0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef
# hadolint ignore=DL3006
COPY server /server
USER 65532:65532
ENTRYPOINT ["/server"]
```

✅ Fix the underlying finding instead of suppressing it inline:

```dockerfile
FROM gcr.io/distroless/static-debian13:nonroot@sha256:0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef
COPY server /server
USER 65532:65532
ENTRYPOINT ["/server"]
```

## secret-arg-env

**Severity:** 🔴 Critical

`ARG` and `ENV` values are persisted in image metadata and build history, where anyone who can inspect or pull the image can read them. The check goes by the name, and needs no Docker daemon. An `ENV` set to nothing, `true` or `false` holds no secret and passes. An `ARG` with such a default is reported, because `--build-arg NPM_TOKEN=…` still puts a real token there.

❌ Passes a secret through `ARG` or `ENV`:

```dockerfile
FROM gcr.io/distroless/static-debian13:nonroot@sha256:0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef
ARG API_TOKEN
COPY server /server
USER 65532:65532
ENTRYPOINT ["/server"]
```

✅ Mount build-time secrets with `RUN --mount=type=secret`, and keep non-secret build metadata explicitly named:

```dockerfile
FROM gcr.io/distroless/static-debian13:nonroot@sha256:0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef
ARG PUBLIC_KEY=pub
COPY server /server
USER 65532:65532
ENTRYPOINT ["/server"]
```

## compose-schema

**Severity:** 🟡 Medium

Docker Compose refuses a file with a key it doesn't know, but you only see that when you run it.

❌ `port` is no key of a service:

```yaml
services:
  app:
    image: ${APP_IMAGE}
    port: ["8080:8080"]
```

✅ `ports` is:

```yaml
services:
  app:
    image: ${APP_IMAGE}
    ports: ["8080:8080"]
```

## compose-privileged

**Severity:** 🔴 Critical

A privileged container has every capability and the host's devices. A process in it can take over the host.

❌ Everything is open:

```yaml
services:
  vpn:
    image: ${VPN_IMAGE}
    privileged: true
```

❌ `ALL` grants every capability:

```yaml
services:
  vpn:
    image: ${VPN_IMAGE}
    cap_add: [ALL]
```

❌ [Docker capabilities](https://docs.docker.com/engine/containers/run/#runtime-privilege-and-linux-capabilities) include broad system administration (`SYS_ADMIN`) and loading kernel modules (`SYS_MODULE`). The check flags both names with or without `CAP_`, in any case:

```yaml
services:
  app:
    image: ${APP_IMAGE}
    cap_add: [SYS_ADMIN, CAP_SYS_MODULE]
```

✅ Add only the capability it needs:

```yaml
services:
  vpn:
    image: ${VPN_IMAGE}
    cap_drop: [ALL]
    cap_add: [NET_ADMIN]
```

## compose-database-port

**Severity:** 🟠 High

[Published ports](https://docs.docker.com/engine/network/port-publishing/) listen on all host addresses by default. Omitting the host port only lets Docker choose one. Other services on the Compose network can connect to `db:5432` without a published port.

The check looks at the container port, even when the host port differs. It covers PostgreSQL (5432), MySQL (3306), SQL Server (1433), Oracle (1521), Redis and Valkey (6379), MongoDB (27017), CouchDB (5984), Cassandra (9042), etcd (2379), Kafka (9092), NATS (4222), RabbitMQ (5672), OpenSearch and Elasticsearch (9200), and Memcached (11211). A different service using one of these ports also matches. ClickHouse's 8123 and 9000 are left out, because Home Assistant, MinIO and SonarQube use them too.

❌ The host address is missing or set to a wildcard (`0.0.0.0` or `::`):

```yaml
services:
  db:
    image: ${DB_IMAGE}
    ports:
      - "15432:5432"
      - { target: 6379, published: "6379", host_ip: "::" }
```

✅ For local clients, bind to loopback:

```yaml
services:
  db:
    image: ${DB_IMAGE}
    ports:
      - "127.0.0.1:15432:5432"
      - { target: 6379, published: "6379", host_ip: "::1" }
```

## compose-unconfined

**Severity:** 🟠 High

Seccomp, AppArmor and SELinux keep a container away from the host's kernel. `unconfined` turns that off.

❌ No system call is blocked:

```yaml
services:
  browser:
    image: ${BROWSER_IMAGE}
    security_opt: ["seccomp:unconfined"]
```

✅ A profile that allows the calls it needs:

```yaml
services:
  browser:
    image: ${BROWSER_IMAGE}
    security_opt: ["seccomp:./chrome-seccomp.json", "no-new-privileges:true"]
```

## compose-docker-socket

**Severity:** 🔴 Critical

Whoever can write to the Docker socket can start a privileged container, so the socket is root on the host. `:ro` doesn't help: it protects the file, and not what you send through it.

❌ The proxy can control the host:

```yaml
services:
  proxy:
    image: ${PROXY_IMAGE}
    volumes:
      - /var/run/docker.sock:/var/run/docker.sock:ro
```

❌ The folder holds the socket:

```yaml
services:
  proxy:
    image: ${PROXY_IMAGE}
    volumes:
      - /var/run:/host/run:ro
```

✅ Give it a file with what it needs:

```yaml
services:
  proxy:
    image: ${PROXY_IMAGE}
    volumes:
      - ./routes.yaml:/etc/proxy/routes.yaml:ro
```

## compose-host-namespace

**Severity:** 🟠 High

With `host`, the container sees the host's network, processes or memory, as if it had no container around it.

❌ It can reach every port that listens on the host:

```yaml
services:
  api:
    image: ${API_IMAGE}
    network_mode: host
```

✅ Open the one port:

```yaml
services:
  api:
    image: ${API_IMAGE}
    ports: ["8080:8080"]
```

## compose-pinned-image

**Severity:** 🟠 High

The same as [`pinned-image`](#pinned-image), for an image that Compose pulls. An image that comes from a variable is up to whoever sets it.

❌ `18` is another release next month:

```yaml
services:
  db:
    image: postgres:18
```

✅ Give it a tag and a digest:

```yaml
services:
  db:
    image: postgres:18.1-alpine@sha256:0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef
```

## compose-inline-dockerfile

**Severity:** 🟡 Medium

No linter reads a Dockerfile that is inside a Compose file.

❌ Nothing checks these lines:

```yaml
services:
  app:
    build:
      context: .
      dockerfile_inline: |
        FROM debian
        COPY . /app
```

✅ Put it in a file:

```yaml
services:
  app:
    build:
      context: .
      dockerfile: app.Dockerfile
```

## utc-timezone

**Severity:** 🟡 Medium

Another time zone skips an hour and repeats one each year, so logs go out of order and a daily job runs twice. `ARG TZ` with `ENV TZ=$TZ` is reported too, because then each build chooses the zone. With `ARG TZ=UTC` it passes.

❌ The container lives in New York:

```dockerfile
FROM gcr.io/distroless/static-debian13:nonroot@sha256:0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef
ENV TZ=America/New_York
COPY server /server
USER 65532:65532
ENTRYPOINT ["/server"]
```

✅ Leave it at UTC, and turn a time into the user's zone when you show it:

```dockerfile
FROM gcr.io/distroless/static-debian13:nonroot@sha256:0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef
COPY server /server
USER 65532:65532
ENTRYPOINT ["/server"]
```

## Rules of other tools

| Tool | On or off, and why | What each rule means |
| --- | --- | --- |
| hadolint | [hadolint.yaml](hadolint.yaml) | `https://github.com/hadolint/hadolint/wiki/DL3006` |
| ShellCheck, in `RUN` | [shellcheck.yaml](shellcheck.yaml) | `https://www.shellcheck.net/wiki/SC2086` |
| BuildKit | [buildkit.yaml](buildkit.yaml) | [Docker's build checks](https://docs.docker.com/reference/build-checks/) |
