# Docker kit

What it is: decided rules for Dockerfiles and Compose files, standalone linting commands, and production distroless Dockerfile templates for Go, Rust, Node.js, Bun and Python.
Why: an image that builds today and pulls different code tomorrow, runs as root, or ships `.env` is the most common container mistake, and no single tool catches all of it.
The one rule: pin every image by tag and digest, run deployed stages as a numeric non-root user (`65532:65532`), always pair builds with a `.dockerignore`, and keep inline `# hadolint ignore=` and `# check=` suppressions off.

## Quick start

Copy [.hadolint.yaml](.hadolint.yaml) to the top of your repository and [scripts/check-docker.ts](scripts/check-docker.ts) into its `scripts/`, then run, from the top:

```sh
# 1. hadolint v2.19.0 with the kit's settings
hadolint --config .hadolint.yaml Dockerfile

# 2. BuildKit's checks, less those the kit turns off, without running a build step
docker buildx build --check --build-arg BUILDKIT_DOCKERFILE_CHECK=skip=ConsistentInstructionCasing,DuplicateStageName,ExposeProtoCasing,FromAsCasing,InvalidBaseImagePlatform,InvalidDefaultArgInFrom,InvalidDefinitionDescription,JSONArgsRecommended,LegacyKeyValueFormat,MaintainerDeprecated,MultipleInstructionsDisallowed,RedundantTargetPlatform,ReservedStageName,SecretsUsedInArgOrEnv,StageNameCasing .

# 3. The kit's own checks (Node 26+; Compose files through docker compose config)
node scripts/check-docker.ts Dockerfile compose.yaml

# 4. The vulnerabilities each deployed image's distribution has fixed (osv-scanner v2.8.1)
osv-scanner scan image --format=json --config=/dev/stdin --allow-no-lockfiles <image> </dev/null >osv.json || true
node scripts/check-docker.ts --vulnerabilities <image> <osv.json
```

- [.hadolint.yaml](.hadolint.yaml) applies every decision in [hadolint.yaml](hadolint.yaml) and [shellcheck.yaml](shellcheck.yaml): it fails on every level, turns inline `# hadolint ignore=` comments off, and ignores exactly the rules and codes the kit turns off.
- `BUILDKIT_DOCKERFILE_CHECK` skips the BuildKit checks [buildkit.yaml](buildkit.yaml) turns off, and overrides a top-level `# check=` directive, while per-instruction `# check=` comments still apply in BuildKit v0.35.2—so [scripts/check-docker.ts](scripts/check-docker.ts) forbids every `# check=` comment and `# hadolint` pragma (`inline-suppression`). The checks come from the Dockerfile frontend of the Docker that runs them; the decisions are for BuildKit v0.35.2. `CopyIgnoredFile` reports from BuildKit v0.27.0 (Docker 29.2) on; an older Docker passes it in silence.
- The script's header says what each check reads and where it stops. A stage a build deploys with `--target` is checked like the last one when you pass `--target <stage>`; a Compose service's `build.target` is read from the file.
- osv-scanner exits 1 on any vulnerability, hence `|| true`; the script keeps those with a fixed version in the image's own distribution, and exits 2 when osv.json holds no JSON. `--config=/dev/stdin` with `</dev/null` keeps a repository's `osv-scanner.toml` from ignoring findings, and `--allow-no-lockfiles` lets an image with no OS packages pass.
- The tests hold `.hadolint.yaml` and the `BUILDKIT_DOCKERFILE_CHECK` value above equal to the decisions. A project that needs a rule or check off edits its copy, with a comment that says why.

## Templates

[templates/](templates) holds five ready-to-copy distroless Dockerfiles and their matching `.dockerignore` files. All five pass every rule in this kit, use BuildKit cache mounts, pin every base image by tag and digest, and run as numeric non-root `USER 65532:65532`:

| Stack | Dockerfile | `.dockerignore` | Runtime base |
| --- | --- | --- | --- |
| Go service | [templates/go.Dockerfile](templates/go.Dockerfile) | [templates/go.Dockerfile.dockerignore](templates/go.Dockerfile.dockerignore) | `gcr.io/distroless/static-debian13:nonroot` (`CGO_ENABLED=0`) |
| Rust service | [templates/rust.Dockerfile](templates/rust.Dockerfile) | [templates/rust.Dockerfile.dockerignore](templates/rust.Dockerfile.dockerignore) | `gcr.io/distroless/cc-debian13:nonroot` (`cargo build --release --locked`; give the target cache an `id` per service) |
| Node.js + pnpm service | [templates/node.Dockerfile](templates/node.Dockerfile) | [templates/node.Dockerfile.dockerignore](templates/node.Dockerfile.dockerignore) | `gcr.io/distroless/nodejs26-debian13:nonroot` |
| Bun service compiled by `bun compile` | [templates/bun.Dockerfile](templates/bun.Dockerfile) | [templates/bun.Dockerfile.dockerignore](templates/bun.Dockerfile.dockerignore) | `gcr.io/distroless/cc-debian13:nonroot` (`libgcc_s` for native add-ons) |
| Python service with uv | [templates/python.Dockerfile](templates/python.Dockerfile) | [templates/python.Dockerfile.dockerignore](templates/python.Dockerfile.dockerignore) | `gcr.io/distroless/cc-debian13:nonroot` (the Python that uv installs needs glibc) |

Copy the Dockerfile next to `go.mod`, `package.json` or `pyproject.toml` as `Dockerfile` and the ignore file as `.dockerignore`, then set the Go package path, the Node or Bun entry point or the Python module. [kits/github-actions/templates/image.yml](../github-actions/templates/image.yml) builds the image in CI, runs step 4 on it, starts it read-only to check that it comes up, fuzzes its OpenAPI operations, and on `main` pushes and signs it. It also stops the image as a deploy does.

**Handle `SIGTERM` in the program.** It runs as process 1, and Linux drops a signal that process 1 has no handler for. Without one, each deploy and each node drain waits for the grace period, then kills the program with its open requests. Go's runtime has a handler, which exits at once with 143: that passes the step in `image.yml`, and drops the open requests too. So on `SIGTERM` stop taking requests, finish the open ones and exit.

## Decided rules

Every rule across all four sources is decided with a factual reason and verified by `go test ./kits/docker/...`:

| Part | What it covers | Decided in |
| --- | --- | --- |
| `hadolint` v2.19.0 | Dockerfile instructions and embedded `RUN` shell scripts via ShellCheck 0.12.0 | [hadolint.yaml](hadolint.yaml) (75 rules), [shellcheck.yaml](shellcheck.yaml) (515 codes) |
| BuildKit v0.35.2 checks | Dockerfile frontend static checks (`UndefinedVar`, `UndefinedArgInFrom`, etc.) | [buildkit.yaml](buildkit.yaml) (22 checks) |
| Kit checks | Pinning, non-root deployed stages, UTC, `.dockerignore`, inline suppressions, `ARG`/`ENV` secrets, and Compose security, run by [scripts/check-docker.ts](scripts/check-docker.ts) | [checks.yaml](checks.yaml) (14 checks) |

The kit's own checks. [RULES.md](RULES.md) shows bad and good code for each, and where other tools explain theirs:

| Check | Fails on |
| --- | --- |
| [`pinned-image`](RULES.md#pinned-image) | a `FROM`, `COPY --from`, `RUN --mount=from=`, or `# syntax=` image without both a tag and a `@sha256:` digest |
| [`final-user`](RULES.md#final-user) | a deployed stage that ends with no `USER` or with a non-numeric / root (`0`) user, or a Compose service that builds one and sets a root `user:` over it |
| [`utc-timezone`](RULES.md#utc-timezone) | a deployed stage that sets `ENV TZ` to a timezone other than UTC, or to an `ARG` with no default |
| [`dockerignore`](RULES.md#dockerignore) | a build with no `.dockerignore` or `<Dockerfile>.dockerignore`, or one that does not exclude `.git` and `.env` |
| [`inline-suppression`](RULES.md#inline-suppression) | a `# check=` comment or a `# hadolint` pragma (`ignore=` or `shell=`, also after `global` or `stage`) outside heredoc bodies |
| [`secret-arg-env`](RULES.md#secret-arg-env) | an `ARG` or `ENV` with a secret-like name (pass secrets via `RUN --mount=type=secret`) |
| [`compose-schema`](RULES.md#compose-schema) | a Compose file `docker compose config` rejects |
| [`compose-privileged`](RULES.md#compose-privileged) | `privileged: true`, a privileged hook, or `cap_add` granting `ALL` or host-escape capabilities (`SYS_ADMIN`, `SYS_MODULE`, `SYS_PTRACE`, `DAC_READ_SEARCH`, `DAC_OVERRIDE`, `SYS_RAWIO`, `BPF`) |
| [`compose-database-port`](RULES.md#compose-database-port) | database or broker ports published on all interfaces, including when Docker picks the host port |
| [`compose-unconfined`](RULES.md#compose-unconfined) | `seccomp:unconfined`, `apparmor:unconfined`, `label:disable`, or `systempaths=unconfined` |
| [`compose-docker-socket`](RULES.md#compose-docker-socket) | a mount of `docker.sock`, `podman.sock`, `containerd.sock`, or `crio.sock`, of a parent folder (`/var`, `/run`, `/var/run`) or of `/` with write access, a volume whose `device` is one of those, or `use_api_socket: true` |
| [`compose-host-namespace`](RULES.md#compose-host-namespace) | `network_mode`, `pid`, `ipc`, `uts`, `cgroup`, or `userns_mode` set to `host` |
| [`compose-pinned-image`](RULES.md#compose-pinned-image) | a service image without a tag and digest (variable-interpolated images are left to the deployer) |
| [`compose-inline-dockerfile`](RULES.md#compose-inline-dockerfile) | `dockerfile_inline`, which Dockerfile linters do not read |

A Dockerfile BuildKit cannot parse or turn into a build fails step 2 with an error, so no kit check repeats it.

## Calls a project may notice

- **OS vs language package pins.** Unpinned `apt-get`, `apk`, `yum`, `dnf`, and `zypper` installs pass (`DL3008`, `DL3018`, `DL3033`, `DL3037`, `DL3041` off) because OS archives drop older package versions. Unpinned `pip`, `npm`, `gem`, `pecl`, `composer`, and `pie` installs fail (`DL3013`, `DL3016`, `DL3028`, `DL3068`, `DL3069`, `DL3070` on) because those registries retain versions.
- **Numeric non-root user on deployed stages.** Kubernetes refuses `runAsNonRoot` when `USER` is a name rather than a UID; build-only stages may run as root (`DL3002`, `DL3066` off).
- **Tag + digest together.** The digest locks the build; the tag documents which release is pinned so Renovate or Dependabot can update it cleanly.

## Picks

| Job | Pick | Refused, and why |
| --- | --- | --- |
| Dockerfile lint | `hadolint` v2.19.0 | `trivy` v0.77.0: inline `#trivy:ignore` cannot be disabled and its release pipeline was compromised in March 2026 (GHSA-69fq-xp46-6x23). `dockle` v0.4.15: stale since 2025-01-06. Checkov: pip-only, 11 Dockerfile checks. |
| Build checks | BuildKit v0.35.2 (`docker buildx build --check`) | Ad-hoc regex checks miss BuildKit frontend evaluation. |
| Compose validation | `docker compose config` | `dclint`: stale, inline disables cannot be turned off. KICS: no release binaries. |
| Image vulnerabilities | `osv-scanner` v2.8.1 | `trivy` (GHSA-69fq-xp46-6x23); `grype` (duplicate scanner). |

The facts behind each refusal are in [atlases/docker/tools.md](../../atlases/docker/tools.md).

## Upgrades

`sh kits/docker/rules.sh` writes the rules `hadolint`, ShellCheck, and BuildKit ship at the pinned releases into [testdata/rules](testdata/rules). `go test ./kits/docker/...` fails when a rule has no decision or a decision names a removed rule. It runs hadolint with `.hadolint.yaml`, BuildKit v0.35.2's checks with the quick start's setting (offline, in the test process), and the script over every fixture in [testdata/fixtures](testdata/fixtures) and the templates, and it runs step 2 with the running Docker over Dockerfiles that pull nothing, which hold the setting and `CopyIgnoredFile`, a check that needs the build context. The tests need hadolint, Node 26+, and `docker` with Compose and a running daemon on BuildKit v0.27.0 or later; CI runs them on v0.35.2.
