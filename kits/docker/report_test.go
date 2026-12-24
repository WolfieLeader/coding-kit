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
			"images: a tag other than latest and a digest",
			map[string]string{"Dockerfile": refs.String(), ".dockerignore": "*\n"},
			nil,
			1,
			[]string{
				"Dockerfile:4: pinned-image: golang:1.27.5" + pinMessage,
				"Dockerfile:5: pinned-image: golang" + sum + pinMessage,
				"Dockerfile:6: pinned-image: golang:latest" + sum + pinMessage,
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
				"compose.yaml:13: compose-privileged: service debug: privileged: true: remove privileged and cap_add: [ALL], and add only the capabilities the service needs",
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

// TestCheckDockerVulnerabilities feeds the script the JSON osv-scanner v2.8.0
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
	{"no setting", map[string]string{"Dockerfile": "FROM scratch AS Build\nENV MODE production\n"}, false, []string{"LegacyKeyValueFormat", "StageNameCasing"}, ""},
	{"setting skips the off check", map[string]string{"Dockerfile": "FROM scratch AS Build\nENV MODE production\n"}, true, []string{"LegacyKeyValueFormat"}, ""},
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
