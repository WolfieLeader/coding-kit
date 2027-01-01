package docker

import (
	"encoding/json/v2"
	"slices"
	"strconv"
	"strings"
	"testing"
)

const (
	sum  = "@sha256:0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef"
	base = "registry.example.com/base:1.0" + sum

	pinMessage    = ": pin it by tag and digest, as name:tag@sha256:<digest>; `docker buildx imagetools inspect name:tag` prints the digest"
	userMessage   = ": set a numeric user other than 0, e.g. 65532:65532"
	socketMessage = ": do not give it the container engine's socket: mount only the paths it needs"
	ignored       = ": add a .dockerignore to the build context, or a <Dockerfile>.dockerignore beside the Dockerfile"
	suppressMsg   = ": remove the inline suppression comment and fix the finding or configure the tool centrally"
	secretMsg     = ": pass secrets with RUN --mount=type=secret instead of ARG or ENV"
	privMessage   = ": remove privileged or the listed capability and grant only what the service needs"
)

// TestCheckDockerReport holds the script's report line for line, and its exit
// status, over small repositories: the stages a build deploys, the image
// references and users it accepts, where it looks for an ignore file, the
// lines it does not read as instructions, what it reads of a Compose file
// through docker compose config, and its usage errors. A want line that ends
// in * matches the lines it starts.
func TestCheckDockerReport(t *testing.T) {
	t.Parallel()

	deployed := "FROM " + base + " AS debug\nRUN echo debug\n\nFROM debug AS slim\nUSER 0\n\nFROM " + base + "\nUSER 65532:65532\n"

	var refs, users strings.Builder

	for _, ref := range []string{
		"golang:1.27.5" + sum, "ghcr.io/org/app:v1" + sum, "localhost:5000/app:1" + sum, "golang:1.27.5", "golang" + sum,
		"golang:latest" + sum, "golang:1.27.5@sha256:0123", "localhost:5000/app" + sum, "registry.example.com:443/app:v2", "Golang:1.27.5" + sum,
	} {
		refs.WriteString("FROM " + ref + "\n")
	}

	refs.WriteString("FROM scratch\nUSER 1\n")

	userArgs := []string{}
	for i, user := range []string{"65532:65532", "1001:0", "1001", "1001:app", "0", "0:1000", "000", "root", "app", "-1", ":1000"} {
		users.WriteString("FROM scratch AS u" + strconv.Itoa(i) + "\nUSER " + user + "\n")
		userArgs = append(userArgs, "--target", "u"+strconv.Itoa(i))
	}

	users.WriteString("FROM scratch\nUSER 1\n")

	tests := []struct {
		name  string
		files map[string]string
		args  []string
		code  int
		want  []string
	}{
		{"deployed: the last stage, by default", map[string]string{"Dockerfile": deployed, ".dockerignore": "*\n"}, nil, 0, nil},
		{
			"deployed: a target and the stage it builds on",
			map[string]string{"Dockerfile": deployed, ".dockerignore": "*\n"},
			[]string{"--target", "DEBUG", "--target", "slim", "--target", "missing", "Dockerfile"},
			1,
			[]string{
				"Dockerfile:1: final-user: no stage named missing to deploy" + userMessage,
				"Dockerfile:1: final-user: stage debug sets no USER" + userMessage,
				"Dockerfile:5: final-user: stage slim runs as USER 0" + userMessage,
			},
		},
		{
			"images: a tag and a digest",
			map[string]string{"Dockerfile": refs.String(), ".dockerignore": "*\n"},
			nil,
			1,
			[]string{
				"Dockerfile:4: pinned-image: golang:1.27.5" + pinMessage,
				"Dockerfile:5: pinned-image: golang" + sum + pinMessage,
				"Dockerfile:7: pinned-image: golang:1.27.5@sha256:0123" + pinMessage,
				"Dockerfile:8: pinned-image: localhost:5000/app" + sum + pinMessage,
				"Dockerfile:9: pinned-image: registry.example.com:443/app:v2" + pinMessage,
				"Dockerfile:10: pinned-image: Golang:1.27.5" + sum + pinMessage,
			},
		},
		{
			"users: a number other than 0, with any group",
			map[string]string{"Dockerfile": users.String(), ".dockerignore": "*\n"},
			append(userArgs, "Dockerfile"),
			1,
			[]string{
				"Dockerfile:10: final-user: stage u4 runs as USER 0" + userMessage,
				"Dockerfile:12: final-user: stage u5 runs as USER 0:1000" + userMessage,
				"Dockerfile:14: final-user: stage u6 runs as USER 000" + userMessage,
				"Dockerfile:16: final-user: stage u7 runs as USER root" + userMessage,
				"Dockerfile:18: final-user: stage u8 runs as USER app" + userMessage,
				"Dockerfile:20: final-user: stage u9 runs as USER -1" + userMessage,
				"Dockerfile:22: final-user: stage u10 runs as USER :1000" + userMessage,
			},
		},
		{"ignore file: none", map[string]string{"Dockerfile": "FROM scratch\nUSER 1\n"}, nil, 1, []string{"Dockerfile:1: dockerignore: no .dockerignore for its build" + ignored}},
		{"ignore file: in a folder above", map[string]string{"deploy/api/Dockerfile": "FROM scratch\nUSER 1\n", "deploy/.dockerignore": "*\n"}, []string{"deploy/api/Dockerfile"}, 0, nil},
		{"ignore file: beside", map[string]string{"deploy/api/Dockerfile": "FROM scratch\nUSER 1\n", "deploy/api/Dockerfile.dockerignore": "*\n"}, []string{"deploy/api/Dockerfile"}, 0, nil},
		{
			"ignore file: another folder's, or another Dockerfile's",
			map[string]string{"deploy/api/Dockerfile": "FROM scratch\nUSER 1\n", "deploy/web/.dockerignore": "*\n", "deploy/api/other.dockerignore": "*\n"},
			[]string{"./deploy/api/Dockerfile"},
			1,
			[]string{"deploy/api/Dockerfile:1: dockerignore: no .dockerignore for its build" + ignored},
		},
		{
			"ignore file: must exclude .git and .env",
			map[string]string{
				"empty/Dockerfile":       "FROM scratch\nUSER 1\n",
				"empty/.dockerignore":    "# empty\nnode_modules\n",
				"no-env/Dockerfile":      "FROM scratch\nUSER 1\n",
				"no-env/.dockerignore":   ".git\n.env.*\n",
				"no-git/Dockerfile":      "FROM scratch\nUSER 1\n",
				"no-git/.dockerignore":   "**/.env\n",
				"unignore/Dockerfile":    "FROM scratch\nUSER 1\n",
				"unignore/.dockerignore": "*\n!.env\n",
				"gitcfg/Dockerfile":      "FROM scratch\nUSER 1\n",
				"gitcfg/.dockerignore":   ".git\n!.git/config\n.env\n",
				"good/Dockerfile":        "FROM scratch\nUSER 1\n",
				"good/.dockerignore":     ".git/\n**/.env\n**/.env.*\n!**/.env.example\n",
			},
			[]string{"empty/Dockerfile", "no-env/Dockerfile", "no-git/Dockerfile", "unignore/Dockerfile", "gitcfg/Dockerfile", "good/Dockerfile"},
			1,
			[]string{
				"empty/Dockerfile:1: dockerignore: empty/.dockerignore does not exclude .git and .env" + ignored,
				"gitcfg/Dockerfile:1: dockerignore: gitcfg/.dockerignore does not exclude .git" + ignored,
				"no-env/Dockerfile:1: dockerignore: no-env/.dockerignore does not exclude .env" + ignored,
				"no-git/Dockerfile:1: dockerignore: no-git/.dockerignore does not exclude .git" + ignored,
				"unignore/Dockerfile:1: dockerignore: unignore/.dockerignore does not exclude .env" + ignored,
			},
		},
		{
			"inline suppressions: flagged everywhere except prose comments and heredoc bodies",
			map[string]string{
				"top.df":        "# check=skip=all\nFROM scratch\nUSER 65532\n",
				"inline.df":     "FROM scratch\n# check=skip=SecretsUsedInArgOrEnv\n# hadolint ignore=DL3006\nRUN echo hi \\\n  # hadolint global ignore=DL3008\n  && echo bye\n# hadolint shell=bash\n# hadolint stage ignore=DL3006\nUSER 65532\n",
				"prose.df":      "FROM scratch\n# hadolint runs on this file in CI\n# check that the binary starts\nUSER 65532\n",
				"heredoc.df":    "FROM scratch\nRUN <<EOF\n# check=skip=all\n# hadolint ignore=DL3006\nEOF\nUSER 65532\n",
				".dockerignore": "*\n",
			},
			[]string{"top.df", "inline.df", "prose.df", "heredoc.df"},
			1,
			[]string{
				"inline.df:2: inline-suppression: # check=skip=SecretsUsedInArgOrEnv" + suppressMsg,
				"inline.df:3: inline-suppression: # hadolint ignore=DL3006" + suppressMsg,
				"inline.df:5: inline-suppression: # hadolint global ignore=DL3008" + suppressMsg,
				"inline.df:7: inline-suppression: # hadolint shell=bash" + suppressMsg,
				"inline.df:8: inline-suppression: # hadolint stage ignore=DL3006" + suppressMsg,
				"top.df:1: inline-suppression: # check=skip=all" + suppressMsg,
			},
		},
		{
			"secret arg/env: catches secret names including prefixed/quoted keys and passes non-secret names",
			map[string]string{
				"Dockerfile":    "ARG GLOBAL_API_KEY\nFROM scratch\nARG API_TOKEN=abc\nARG NODE_ENV=production\nARG APP_ENV=staging\nARG TOKEN_TTL=3600\nARG PUBLIC_KEY=pub\nARG SECRET_FILE=/run/secrets/db\nARG AUTH_VERSION=2\nARG SECRET_MOUNT_PATH=/run/secrets\nARG API_KEY_HEADER=X-Api-Key\nARG PASSWORD_MIN_LENGTH=12 TOKEN_TTL_SECONDS=60 TOKEN_MAX_AGE=60 AUTH_HEADER_NAME=X-Auth\nENV DB_PASSWORD=secret PASSWD=x AUTH_HEADER=Authorization\nENV EMAIL_HOST_PASSWORD=x URL_SIGNING_SECRET=x PORT_API_TOKEN=x\nENV \"API_TOKEN\"=b\nARG \"DB_TOKEN\"=b\nUSER 65532\n",
				".dockerignore": "*\n",
			},
			nil,
			1,
			[]string{
				"Dockerfile:1: secret-arg-env: ARG GLOBAL_API_KEY" + secretMsg,
				"Dockerfile:3: secret-arg-env: ARG API_TOKEN" + secretMsg,
				"Dockerfile:13: secret-arg-env: ENV DB_PASSWORD" + secretMsg,
				"Dockerfile:13: secret-arg-env: ENV PASSWD" + secretMsg,
				"Dockerfile:14: secret-arg-env: ENV EMAIL_HOST_PASSWORD" + secretMsg,
				"Dockerfile:14: secret-arg-env: ENV PORT_API_TOKEN" + secretMsg,
				"Dockerfile:14: secret-arg-env: ENV URL_SIGNING_SECRET" + secretMsg,
				"Dockerfile:15: secret-arg-env: ENV API_TOKEN" + secretMsg,
				"Dockerfile:16: secret-arg-env: ARG DB_TOKEN" + secretMsg,
			},
		},
		{
			"secret arg/env: an ENV that is empty or a switch holds no secret, and what a build gives an ARG can",
			map[string]string{
				"Dockerfile":    "FROM scratch\nARG DB_PASSWORD= API_TOKEN=\"\" NPM_TOKEN=false\nENV ADMIN_PASSWORD='' METRICS_AUTH=\"\" USE_AUTH_PLUGIN=True\nENV DB_PASSWORD=$DB_PASSWORD\nUSER 65532\n",
				".dockerignore": "*\n",
			},
			nil,
			1,
			[]string{
				"Dockerfile:2: secret-arg-env: ARG API_TOKEN" + secretMsg,
				"Dockerfile:2: secret-arg-env: ARG DB_PASSWORD" + secretMsg,
				"Dockerfile:2: secret-arg-env: ARG NPM_TOKEN" + secretMsg,
				"Dockerfile:4: secret-arg-env: ENV DB_PASSWORD" + secretMsg,
			},
		},
		{
			"quoted/escaped --mount=from and duplicate # syntax= directive",
			map[string]string{
				"mount.df":      "FROM scratch\nRUN --mount=\"from=alpine:latest,type=bind,source=/bin,target=/mnt\" true\nRUN --mount='type=bind,from=busybox:1.37,target=/m' true\nRUN --mount=type=bind,fr\\om=debian:12,target=/m true\nRUN --mou\"nt\"=type=bind,from=ubuntu:24.04,target=/m true\nRUN --mount=\"type=bind,\\\"from=fedora:41\\\",target=/m\" true\nRUN --mount=type=bind,\"source=/x,from=rockylinux:9\",target=/m true\nRUN --mount=type=bind,\"from=golang:1.27.5" + sum + ",target=/m\" true\nUSER 65532\n",
				"syntax.df":     "# syntax=docker/dockerfile:1\n# syntax=docker/dockerfile:1.20.0" + sum + "\nFROM scratch\nUSER 65532\n",
				".dockerignore": "*\n",
			},
			[]string{"mount.df", "syntax.df"},
			1,
			[]string{
				"mount.df:2: pinned-image: alpine:latest" + pinMessage,
				"mount.df:3: pinned-image: busybox:1.37" + pinMessage,
				"mount.df:4: pinned-image: debian:12" + pinMessage,
				"mount.df:5: pinned-image: ubuntu:24.04" + pinMessage,
				"mount.df:6: pinned-image: fedora:41" + pinMessage,
				"mount.df:7: pinned-image: rockylinux:9" + pinMessage,
				"syntax.df:1: pinned-image: docker/dockerfile:1" + pinMessage,
			},
		},
		{
			"ENV/ARG precedence and parent-stage inheritance match BuildKit",
			map[string]string{
				"chain.df":              "FROM scratch AS base\nENV APP_UID=65532\nFROM base AS mid\nFROM mid\nUSER ${APP_UID}\n",
				"same-arg-wins.df":      "FROM scratch\nENV X=65532\nARG X=0\nUSER ${X}\n",
				"child-arg-wins.df":     "FROM scratch AS base\nENV X=65532\nFROM base\nARG X=0\nUSER ${X}\n",
				"arg-overrides-root.df": "FROM scratch\nENV X=0\nARG X=65532\nUSER ${X}\n",
				"parent-arg.df":         "FROM scratch AS base\nARG X=0\nFROM base\nUSER ${X:-65532}\n",
				"env-same-line.df":      "FROM scratch\nENV X=0\nENV X=65532 Y=${X}\nUSER ${Y}\n",
				"arg-quoted-key.df":     "FROM scratch\nENV X=0\nARG \"X\"=65532\nUSER ${X}\n",
				"arg-global.df":         "ARG X=0\nFROM scratch\nENV X=65532\nARG X\nUSER ${X}\n",
				"from-env-root.df":      "FROM scratch AS base\nENV X=0\nARG X=65532\nFROM base\nUSER ${X}\n",
				"from-env-root-mid.df":  "FROM scratch AS base\nENV X=0\nARG X=65532\nFROM base AS mid\nFROM mid\nUSER ${X}\n",
				"from-env-global.df":    "ARG X=65532\nFROM scratch AS base\nENV X=0\nARG X\nFROM base\nUSER ${X}\n",
				"from-env-user.df":      "FROM scratch AS base\nENV X=65532\nARG X=0\nFROM base\nUSER ${X}\n",
				"arg-same-line.df":      "FROM scratch\nARG A=65532 B=${A}\nUSER ${B}\n",
				".dockerignore":         "*\n",
			},
			[]string{"chain.df", "same-arg-wins.df", "child-arg-wins.df", "arg-overrides-root.df", "parent-arg.df", "env-same-line.df", "arg-quoted-key.df", "arg-global.df", "from-env-root.df", "from-env-root-mid.df", "from-env-global.df", "from-env-user.df", "arg-same-line.df"},
			1,
			[]string{
				"arg-global.df:5: final-user: the final stage runs as USER ${X}" + userMessage,
				"arg-quoted-key.df:4: final-user: the final stage runs as USER ${X}" + userMessage,
				"child-arg-wins.df:5: final-user: the final stage runs as USER ${X}" + userMessage,
				"env-same-line.df:4: final-user: the final stage runs as USER ${Y}" + userMessage,
				"from-env-global.df:6: final-user: the final stage runs as USER ${X}" + userMessage,
				"from-env-root-mid.df:6: final-user: the final stage runs as USER ${X}" + userMessage,
				"from-env-root.df:5: final-user: the final stage runs as USER ${X}" + userMessage,
				"parent-arg.df:4: final-user: the final stage runs as USER ${X:-65532}" + userMessage,
				"same-arg-wins.df:4: final-user: the final stage runs as USER ${X}" + userMessage,
			},
		},
		{
			"compose: CAP_ALL and host-escape capabilities",
			map[string]string{"compose.yaml": "services:\n  app:\n    image: " + base + "\n    cap_add: [CAP_ALL, SYS_PTRACE, CAP_DAC_READ_SEARCH, DAC_OVERRIDE, SYS_RAWIO, CAP_BPF]\n"},
			nil,
			1,
			[]string{
				"compose.yaml:4: compose-privileged: service app: cap_add: CAP_ALL" + privMessage,
				"compose.yaml:4: compose-privileged: service app: cap_add: CAP_BPF" + privMessage,
				"compose.yaml:4: compose-privileged: service app: cap_add: CAP_DAC_READ_SEARCH" + privMessage,
				"compose.yaml:4: compose-privileged: service app: cap_add: DAC_OVERRIDE" + privMessage,
				"compose.yaml:4: compose-privileged: service app: cap_add: SYS_PTRACE" + privMessage,
				"compose.yaml:4: compose-privileged: service app: cap_add: SYS_RAWIO" + privMessage,
			},
		},
		{
			"compose: podman, containerd, crio sockets on path or target, normalized paths, configs/secrets, and /var parent mounts",
			map[string]string{"compose.yaml": "services:\n" +
				"  a:\n    image: " + base + "\n    volumes: [\"/run/containerd/containerd.sock:/host/c.sock:ro\"]\n" +
				"  b:\n    image: " + base + "\n    volumes: [\"/var/run/crio/crio.sock:/host/crio.sock:ro\"]\n" +
				"  c:\n    image: " + base + "\n    volumes: [\"${SOCK}:/run/podman/podman.sock\"]\n" +
				"  d:\n    image: " + base + "\n    volumes: [\"${SOCK}:/run/containerd/containerd.sock\"]\n" +
				"  e:\n    image: " + base + "\n    volumes: [\"${SOCK}:/var/run/crio/crio.sock\"]\n" +
				"  f:\n    image: " + base + "\n    volumes: [\"/var:/host/var:ro\"]\n" +
				"  g:\n    image: " + base + "\n    volumes: [\"//var/run:/host/r1:ro\", \"/var/./run:/host/r2:ro\"]\n" +
				"  h:\n    image: " + base + "\n    configs: [{source: sc, target: /etc/sock}]\n    secrets: [{source: ss, target: /run/secrets/sock}]\n" +
				"configs:\n  sc:\n    file: /var/run/docker.sock\n" +
				"secrets:\n  ss:\n    file: /run/podman/podman.sock\n"},
			nil,
			1,
			[]string{
				"compose.yaml:4: compose-docker-socket: service a: mounts /run/containerd/containerd.sock" + socketMessage,
				"compose.yaml:7: compose-docker-socket: service b: mounts /var/run/crio/crio.sock" + socketMessage,
				"compose.yaml:10: compose-docker-socket: service c: mounts ${SOCK}" + socketMessage,
				"compose.yaml:13: compose-docker-socket: service d: mounts ${SOCK}" + socketMessage,
				"compose.yaml:16: compose-docker-socket: service e: mounts ${SOCK}" + socketMessage,
				"compose.yaml:19: compose-docker-socket: service f: mounts /var" + socketMessage,
				"compose.yaml:22: compose-docker-socket: service g: mounts //var/run" + socketMessage,
				"compose.yaml:22: compose-docker-socket: service g: mounts /var/./run" + socketMessage,
				"compose.yaml:25: compose-docker-socket: service h: mounts /var/run/docker.sock" + socketMessage,
				"compose.yaml:26: compose-docker-socket: service h: mounts /run/podman/podman.sock" + socketMessage,
			},
		},
		{
			"lines that are no instruction: a heredoc's body, a continued line, a comment",
			map[string]string{
				"Dockerfile":    "# escape=`\nFROM scratch AS build\nRUN <<EOF\nFROM alpine:3\nUSER root\nEOF\nCOPY `\n# a comment\n  --from=alpine:3 /a /b\nFROM scratch\nUSER 65532\n",
				".dockerignore": "*\n",
			},
			nil,
			1,
			[]string{"Dockerfile:7: pinned-image: alpine:3" + pinMessage},
		},
		{
			// BuildKit drops a comment before it looks for the escape at its end, and reads two escapes at the end of
			// a line as one escaped character (parser.go, isComment and lineContinuationRegex).
			"continued lines: neither a comment nor an escaped escape continues",
			map[string]string{
				"Dockerfile":    "# the base \\\nFROM ubuntu:latest\nUSER 65532\n  # why root \\\nUSER root\n",
				"escaped.df":    "FROM scratch\nUSER 65532\nRUN echo \\\\\nUSER root\n",
				"tick.df":       "# escape=`\nFROM scratch\nUSER 65532\n# C:\\app`\nUSER root\n",
				"joined.df":     "FROM scratch\nUSER 65532\nRUN echo a \\\n  # a comment \\\nUSER root\n",
				".dockerignore": "*\n",
			},
			[]string{"Dockerfile", "escaped.df", "tick.df", "joined.df"},
			1,
			[]string{
				"Dockerfile:2: pinned-image: ubuntu:latest" + pinMessage,
				"Dockerfile:5: final-user: the final stage runs as USER root" + userMessage,
				"escaped.df:4: final-user: the final stage runs as USER root" + userMessage,
				"tick.df:5: final-user: the final stage runs as USER root" + userMessage,
			},
		},
		{
			"heredocs: a word of its own opens one, and a << in a string, or a shift, does not",
			map[string]string{
				"Dockerfile": "FROM scratch AS build\nRUN python3 - <<'EOF' && echo done\nUSER root\nEOF\nCOPY <<-\"END\" /motd\nUSER root\n\tEND\n" +
					"FROM scratch\nUSER 65532\nRUN echo \"see <<EOF\" 'cat <<EOF' $((1<<two))\nUSER root\n",
				".dockerignore": "*\n",
			},
			nil,
			1,
			[]string{"Dockerfile:11: final-user: the final stage runs as USER root" + userMessage},
		},
		{
			"syntax: after a #! line, where BuildKit reads no other directive",
			map[string]string{
				"Dockerfile":    "#!/usr/bin/env -S docker build -f\n# syntax=docker/dockerfile:1\n# escape=`\nFROM scratch\nUSER 0\nRUN echo \\\nUSER 65532\n",
				"pinned.df":     "#!/bin/sh\n# syntax=docker/dockerfile:1.20.0" + sum + "\nFROM scratch\nUSER 65532\n",
				".dockerignore": "*\n",
			},
			[]string{"Dockerfile", "pinned.df"},
			1,
			[]string{
				"Dockerfile:2: pinned-image: docker/dockerfile:1" + pinMessage,
				"Dockerfile:5: final-user: the final stage runs as USER 0" + userMessage,
			},
		},
		{
			"compose: every way to the engine's socket",
			map[string]string{"compose.yaml": "services:\n" +
				"  api:\n    image: " + base + "\n    use_api_socket: true\n" +
				"  device:\n    image: " + base + "\n    volumes: [\"engine:/engine\"]\n" +
				"  folder:\n    image: " + base + "\n    volumes: [\"/var/run/:/host/run:ro\"]\n" +
				"  root:\n    image: " + base + "\n    volumes: [\"/:/host\"]\n" +
				"  variable:\n    image: " + base + "\n    volumes: [\"${DOCKER_SOCK:-/var/run/docker.sock}:/var/run/docker.sock\"]\n" +
				"volumes:\n  engine:\n    driver_opts: {type: none, o: bind, device: /run/podman}\n"},
			nil,
			1,
			[]string{
				"compose.yaml:4: compose-docker-socket: service api: use_api_socket: true" + socketMessage,
				"compose.yaml:7: compose-docker-socket: service device: mounts /run/podman" + socketMessage,
				"compose.yaml:10: compose-docker-socket: service folder: mounts /var/run/" + socketMessage,
				"compose.yaml:13: compose-docker-socket: service root: mounts /" + socketMessage,
				"compose.yaml:16: compose-docker-socket: service variable: mounts ${DOCKER_SOCK:-/var/run/docker.sock}" + socketMessage,
			},
		},
		{
			"compose: mounts that hold no engine socket",
			map[string]string{"compose.yaml": "services:\n  app:\n    image: " + base + "\n    use_api_socket: false\n    volumes:\n" +
				"      - run:/run\n      - data:/data\n      - /var/run/postgresql:/var/run/postgresql\n      - ./run:/var/run\n      - /:/rootfs:ro\n      - /srv/docker.sock.d:/conf\n    tmpfs: [/run]\n" +
				"volumes:\n  run: {}\n  data:\n    driver_opts: {type: none, o: bind, device: /srv/data}\n"},
			nil,
			0,
			nil,
		},
		{
			"compose: a root user on a service that builds, whatever its Dockerfile says",
			map[string]string{
				"compose.yaml": "services:\n  app:\n    build: .\n    user: root\n  group:\n    build: .\n    user: \"0:1000\"\n  caller:\n    build: .\n    user: ${UID:-1000}\n" +
					"  init:\n    image: " + base + "\n    user: root\n  numeric:\n    build: .\n    user: \"1000:0\"\n",
				"Dockerfile":    "FROM scratch\nUSER 65532:65532\n",
				".dockerignore": "*\n",
			},
			nil,
			1,
			[]string{
				"compose.yaml:4: final-user: service app: user: root" + userMessage,
				"compose.yaml:7: final-user: service group: user: 0:1000" + userMessage,
			},
		},
		{
			"compose: included services, every profile, no env file read, and the stage a build deploys",
			map[string]string{
				"compose.yaml": "include:\n  - deploy/db.yml\nservices:\n  app:\n    build:\n      context: .\n      dockerfile: app.df\n      target: run\n" +
					"    env_file: app.env\n  debug:\n    image: " + base + "\n    profiles: [debug]\n    privileged: true\n",
				"deploy/db.yml": "services:\n  db:\n    image: postgres:18\n",
				"app.df":        "FROM scratch AS run\nCOPY app /app\nFROM scratch\nUSER 65532:65532\n",
				".dockerignore": "*\n",
			},
			nil,
			1,
			[]string{
				"app.df:1: final-user: stage run sets no USER" + userMessage,
				"compose.yaml:1: compose-pinned-image: service db: image postgres:18" + pinMessage,
				"compose.yaml:13: compose-privileged: service debug: privileged: true: remove privileged or the listed capability and grant only what the service needs",
			},
		},
		{
			"compose: incomplete .dockerignore in build context",
			map[string]string{
				"compose.yaml":      "services:\n  app:\n    build: ./svc\n",
				"svc/.dockerignore": "node_modules\n",
			},
			nil,
			1,
			[]string{
				"compose.yaml:3: dockerignore: service app: svc/.dockerignore does not exclude .git and .env" + ignored,
			},
		},
		{
			"ignore file: one that many builds read is reported once",
			map[string]string{
				"compose.yaml":     "services:\n  api:\n    build: .\n  job:\n    build: .\n  web:\n    build: ./web\n",
				"Dockerfile":       "FROM scratch\nUSER 1\n",
				".dockerignore":    "node_modules\n",
				"web/Dockerfile":   "FROM scratch\nUSER 1\n",
				"other.Dockerfile": "FROM scratch\nUSER 1\n",
			},
			[]string{"compose.yaml", "Dockerfile", "other.Dockerfile"},
			1,
			[]string{
				"compose.yaml:3: dockerignore: service api: .dockerignore does not exclude .git and .env" + ignored,
				"compose.yaml:7: dockerignore: service web: no .dockerignore in its build context web" + ignored,
			},
		},
		{
			"compose: an include the repository does not have",
			map[string]string{"compose.yaml": "include:\n  - deploy/missing.yml\nservices:\n  app:\n    image: " + base + "\n"},
			nil,
			1,
			[]string{"compose.yaml:1: compose-schema: *deploy/missing.yml*"},
		},
		{"usage: an unknown flag", map[string]string{}, []string{"--nope"}, 2, []string{"error: --nope is no flag this script takes, or takes no value", "*"}},
		{"usage: a target with no stage", map[string]string{}, []string{"--target"}, 2, []string{"error: --target is no flag this script takes, or takes no value", "*"}},
		{"usage: a file that is not there", map[string]string{}, []string{"Dockerfile"}, 2, []string{"error: file not found: Dockerfile", "*"}},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()

			dir := t.TempDir()
			write(t, dir, tt.files)

			got, code := checkDocker(t, dir, "", tt.args...)
			if code != tt.code || !matches(got, tt.want) {
				t.Errorf("exit %d, reported\n%s\nwant exit %d and\n%s", code, strings.Join(got, "\n"), tt.code, strings.Join(tt.want, "\n"))
			}
		})
	}
}

// TestDockerignoreStopsAtCWD verifies that looking upward for a .dockerignore
// stops at the current working directory even when the Dockerfile is given as
// an absolute path.
func TestDockerignoreStopsAtCWD(t *testing.T) {
	t.Parallel()

	parent := t.TempDir()
	child := parent + "/repo"
	write(t, parent, map[string]string{
		".dockerignore":   "*\n",
		"repo/Dockerfile": "FROM scratch\nUSER 65532\n",
	})

	abs := child + "/Dockerfile"
	got, code := checkDocker(t, child, "", abs)
	want := []string{abs + ":1: dockerignore: no .dockerignore for its build" + ignored}
	if code != 1 || !matches(got, want) {
		t.Errorf("exit %d, reported\n%s\nwant exit 1 and\n%s", code, strings.Join(got, "\n"), strings.Join(want, "\n"))
	}
}

// matches reports whether each line is its want line, or starts with it
// when the want line ends in *, or holds it when it also starts with one,
// and the last want line "*" matches any lines left.
func matches(got, want []string) bool {
	if len(want) > 0 && want[len(want)-1] == "*" && len(got) >= len(want)-1 {
		got, want = got[:len(want)-1], want[:len(want)-1]
	}

	return slices.EqualFunc(got, want, func(g, w string) bool {
		head, wild := strings.CutSuffix(w, "*")
		if !wild {
			return g == w
		}

		prefix, middle, inner := strings.Cut(head, "*")
		if inner {
			return strings.HasPrefix(g, prefix) && strings.Contains(g[len(prefix):], middle)
		}

		return strings.HasPrefix(g, head)
	})
}

// TestCheckDockerVulnerabilities feeds the script the JSON osv-scanner v2.8.1
// prints with --format=json, cut to the fields it reads: it reports the
// vulnerability Debian 13 has fixed, and leaves out the one fixed only in
// another release.
func TestCheckDockerVulnerabilities(t *testing.T) {
	t.Parallel()

	printed := `{"results": [{"packages": [{"package": {"name": "openssl", "version": "3.5.1-1", "ecosystem": "Debian:13"},
	  "vulnerabilities": [
	    {"id": "DEBIAN-CVE-2026-1", "affected": [{"package": {"name": "openssl", "ecosystem": "Debian:13"}, "ranges": [{"events": [{"introduced": "0"}, {"fixed": "3.5.1-2"}]}]}]},
	    {"id": "DEBIAN-CVE-2026-2", "affected": [{"package": {"name": "openssl", "ecosystem": "Debian:13"}, "ranges": [{"events": [{"introduced": "0"}]}]},
	                                            {"package": {"name": "openssl", "ecosystem": "Debian:14"}, "ranges": [{"events": [{"introduced": "0"}, {"fixed": "3.6.0-1"}]}]}]}
	  ]}]}]}`

	for _, tt := range []struct {
		stdin string
		code  int
		want  []string
	}{
		{printed, 1, []string{"debian:13: DEBIAN-CVE-2026-1: openssl 3.5.1-1 (Debian:13) is fixed in 3.5.1-2: move the image to a release with the fix"}},
		{`{"results": []}`, 0, nil},
		{"not json", 2, []string{"error: read osv-scanner's JSON on standard input: *", "*"}},
	} {
		got, code := checkDocker(t, t.TempDir(), tt.stdin, "--vulnerabilities", "debian:13")
		if code != tt.code || !matches(got, tt.want) {
			t.Errorf("%.20s: exit %d, reported\n%s\nwant exit %d and\n%s", tt.stdin, code, strings.Join(got, "\n"), tt.code, strings.Join(tt.want, "\n"))
		}
	}
}

// TestBuildKitSetting holds the README's BUILDKIT_DOCKERFILE_CHECK to the
// decisions: it skips every BuildKit check that is off, and nothing else.
func TestBuildKitSetting(t *testing.T) {
	t.Parallel()

	k := load(t)

	if got, want := buildKitSetting(t), "skip="+strings.Join(Named(k.Checks, stateOff), ","); got != want {
		t.Errorf("README.md passes BUILDKIT_DOCKERFILE_CHECK=%s, want %s", got, want)
	}
}

// dockerCases are Dockerfiles that pull nothing, for step 2 of the quick start
// with the running Docker. They prove what the in-process run cannot:
// CopyIgnoredFile needs the build context's .dockerignore (and BuildKit
// v0.27.0 or later), and Docker fails on a blank base name with
// InvalidDefaultArgInFrom skipped.
var dockerCases = []struct {
	name    string
	files   map[string]string
	setting bool // pass the README's BUILDKIT_DOCKERFILE_CHECK
	want    []string
	err     string
}{
	{"no setting", map[string]string{"Dockerfile": "FROM scratch AS Build\nWORKDIR app\n"}, false, []string{"StageNameCasing", "WorkdirRelativePath"}, ""},
	{"setting skips the off check", map[string]string{"Dockerfile": "FROM scratch AS Build\nWORKDIR app\n"}, true, []string{"WorkdirRelativePath"}, ""},
	{"wildcard copy of ignored files", map[string]string{"Dockerfile": "FROM scratch\nCOPY *.env /app/\n", ".dockerignore": "*.env\n", "a.env": ""}, true, []string{"CopyIgnoredFile"}, ""},
	{"misspelled variable", map[string]string{"Dockerfile": "FROM scratch\nENV PATH=/app/bin:$PATHH\n"}, true, []string{"UndefinedVar"}, ""},
	{"blank base name", map[string]string{"Dockerfile": "ARG IMAGE\nFROM ${IMAGE}\n"}, true, nil, "base name (${IMAGE}) should not be blank"},
}

// TestBuildKitSettingInDocker runs the quick start's docker buildx build
// --check, with its output in JSON, over dockerCases. It needs a running
// Docker daemon.
func TestBuildKitSettingInDocker(t *testing.T) {
	t.Parallel()

	setting := []string{"--build-arg", "BUILDKIT_DOCKERFILE_CHECK=" + buildKitSetting(t)}

	for _, tt := range dockerCases {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()

			dir := t.TempDir()
			write(t, dir, tt.files)

			args := []string{"buildx", "build", "--call", "check,format=json"}
			if tt.setting {
				args = append(args, setting...)
			}

			// 1: a check reported something, or the build failed.
			stdout, _ := run(t, dir, 1, "docker", append(args, ".")...)

			var out struct {
				Warnings []struct {
					RuleName string `json:"ruleName"`
				} `json:"warnings"`
				BuildError struct {
					Message string `json:"message"`
				} `json:"buildError"`
			}
			if err := json.Unmarshal([]byte(stdout), &out); err != nil {
				t.Fatalf("read docker buildx's check: %v\n%s", err, stdout)
			}

			var got []string
			for _, w := range out.Warnings {
				got = append(got, w.RuleName)
			}

			slices.Sort(got)

			if !slices.Equal(got, tt.want) || out.BuildError.Message != tt.err {
				t.Errorf("reported %v and error %q, want %v and %q", got, out.BuildError.Message, tt.want, tt.err)
			}
		})
	}
}
