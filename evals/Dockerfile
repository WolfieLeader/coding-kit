# The image of `--docker-image`: the toolchains, the kit's tools built for Linux, and the agent CLIs.
#
#   docker build -f evals/Dockerfile -t coding-kit-eval .
#   node evals/run.ts --verify-hidden --docker-image=coding-kit-eval
#   node evals/run.ts --verify-checks --docker-image=coding-kit-eval
#
# Dockerfile.dockerignore keeps the hidden tests and the reference solutions out of the build.
FROM ubuntu:24.04@sha256:541f4bc68ba6724c7bbf055e3f8e9fd1be134f690a5521a22e7904249ed82f09 AS toolchains
RUN apt-get update \
    && apt-get install -y --no-install-recommends build-essential ca-certificates curl git unzip xz-utils \
    && rm -rf /var/lib/apt/lists/*
COPY kits/repo/tools/tools.tsv kits/repo/tools/ubuntu.sh /tmp/tools/
RUN sh /tmp/tools/ubuntu.sh
COPY kits/rust/scripts/install-rust.sh /tmp/
RUN PREFIX=/usr/local sh /tmp/install-rust.sh
ENV UV_PYTHON_INSTALL_DIR=/usr/local/python
RUN uv python install 3.15.3 \
    && ln -s "$(uv python find 3.15.3)" /usr/local/bin/python3

FROM toolchains AS kit-tools
WORKDIR /src
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml ./
COPY kits/typescript/coding-kit/package.json kits/typescript/coding-kit/
RUN pnpm --filter coding-kit install --frozen-lockfile --ignore-scripts
COPY . .
RUN node evals/kit-overlays.ts /opt/coding-kit

FROM toolchains
# The runs take the user of the machine that starts them, so any user must be able to write to this home.
# Compiling the standard library for the race detector takes longer than a grading step has.
ENV HOME=/home/eval
SHELL ["/bin/bash", "-o", "pipefail", "-c"]
RUN mkdir -p "$HOME" \
    && go build std \
    && go build -race std \
    && chmod -R a+rwX "$HOME"
RUN curl -fsSL "https://nodejs.org/dist/$(node --version)/node-$(node --version)-linux-$(node -p process.arch).tar.xz" \
      | tar -xJ -C /usr/local --strip-components=1 --wildcards '*/lib/node_modules/npm' '*/bin/npm' \
    && npm install --global --cache /tmp/npm \
      @anthropic-ai/claude-code@2.1.358 @openai/codex@0.180.0 @google/gemini-cli@0.74.1 \
    && rm -rf /tmp/npm
COPY --from=kit-tools /opt/coding-kit /opt/coding-kit
USER 65532:65532
WORKDIR /workspace
