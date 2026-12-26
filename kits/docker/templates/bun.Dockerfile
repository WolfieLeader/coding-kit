# A Bun service compiled to one executable: install with pnpm, build with `bun compile`, then ship
# only the executable on a distroless glibc base as a numeric non-root user. Copy it next to
# package.json as Dockerfile, with bun.Dockerfile.dockerignore as .dockerignore, and set the entry
# point. The base is `cc`, not `base`: native add-ons such as @node-rs/argon2 need libgcc_s.so.1.
FROM node:26.15.1-trixie-slim@sha256:a74d637856659a6f5bb7e8e815a0c9c0be1901711ae0d0279c1e8a53e8d0c27e AS build
COPY --from=oven/bun:1.5.0-slim@sha256:87bb0c95059d336a4f0eeb75385e4035a6027e7323ac0d91587c2fa83e44123d /usr/local/bin/bun /usr/local/bin/bun
RUN npm install --global pnpm@12.31.0
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN --mount=type=cache,id=pnpm,target=/var/cache/pnpm \
    pnpm install --store-dir /var/cache/pnpm --frozen-lockfile
COPY . .
# `=strict` refuses every way a string becomes code, so only the code inside the executable runs,
# and a library that tries `new Function` takes its plain-code path, which the executable compiles
# ahead of time. For a CPU-bound Effect program, also measure `--no-aot`.
RUN bun compile --disallow-code-generation-from-strings=strict --outfile /app/server src/server.ts

FROM gcr.io/distroless/cc-debian13:nonroot@sha256:147226966a55b5d45e282d5c504872f2b0abcc2ef2a3a7eba44f8e175f872bdd
ENV TZ=UTC
COPY --from=build /app/server /server
USER 65532:65532
CMD ["/server"]
