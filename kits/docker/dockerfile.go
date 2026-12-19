package docker

import (
	"bytes"
	"context"
	"errors"
	"path"
	"slices"
	"strconv"
	"strings"

	"github.com/distribution/reference"
	"github.com/moby/buildkit/client/llb/sourceresolver"
	"github.com/moby/buildkit/frontend/dockerfile/dockerfile2llb"
	"github.com/moby/buildkit/frontend/dockerfile/instructions"
	"github.com/moby/buildkit/frontend/dockerfile/parser"
	"github.com/moby/buildkit/frontend/dockerfile/shell"
	digest "github.com/opencontainers/go-digest"
	ocispecs "github.com/opencontainers/image-spec/specs-go/v1"
)

// platform is the one the checks build for, whatever machine runs them, so
// that every machine reports the same.
var platform = ocispecs.Platform{OS: "linux", Architecture: "amd64"}

// offline answers BuildKit's questions about images with an empty image
// config, as for scratch: the checks ask no registry.
type offline struct{}

func (offline) ResolveImageConfig(_ context.Context, ref string, _ sourceresolver.Opt) (string, digest.Digest, []byte, error) {
	return ref, "", []byte("{}"), nil
}

// Dockerfile runs the BuildKit checks that are on and the kit's own checks
// of the Dockerfile in data, named file. A Dockerfile BuildKit cannot read
// or build is a dockerfile-build finding. deployed names the stages besides
// the last that a build deploys with --target: their user is checked too.
func (k *Kit) Dockerfile(ctx context.Context, file string, data []byte, deployed []string) []Finding {
	var findings []Finding

	_, err := dockerfile2llb.Dockerfile2LLB(ctx, data, dockerfile2llb.ConvertOpt{
		BuildPlatforms: []ocispecs.Platform{platform},
		// With no client, BuildKit reads its settings from the file's
		// check directive, which the kit refuses.
		MetaResolver:   offline{},
		AllStages:      true,
		TargetPlatform: &platform,
		Warn: func(rule, _, _, message string, location []parser.Range) {
			if k.On(rule) {
				findings = append(findings, Finding{File: file, Line: line(location), Rule: rule, Message: message + " (BuildKit)"})
			}
		},
	})
	if err != nil {
		findings = append(findings, k.buildError(file, err))
	}

	// What BuildKit could not build, it reported above.
	d, err := k.parse(file, data)
	if err != nil {
		return findings
	}

	if syntax, _, location, ok := parser.ParseDirective("syntax", data); ok {
		d.image(syntax, line(location))
	}

	for i := range d.stages {
		d.stage(i)
	}

	for _, i := range d.deployed(deployed) {
		d.user(i)
		d.timezone(i)
	}

	return append(findings, d.findings...)
}

// Images returns the images the deployed stages of a Dockerfile are built
// on: what a registry ships in the image, for kit audit to scan.
func (k *Kit) Images(file string, data []byte, deployed []string) []Image {
	d, err := k.parse(file, data)
	if err != nil {
		return nil
	}

	var images []Image

	for _, i := range d.deployed(deployed) {
		for p := d.parent(i); p >= 0; p = d.parent(i) {
			i = p
		}

		if ref := d.expand(d.stages[i].BaseName, d.global); ref != "" && !strings.EqualFold(ref, "scratch") &&
			!slices.ContainsFunc(images, func(img Image) bool { return img.Ref == ref }) {
			images = append(images, Image{File: file, Line: line(d.stages[i].Location), Ref: ref})
		}
	}

	return images
}

// parse reads the stages and global arguments of a Dockerfile.
func (k *Kit) parse(file string, data []byte) (*dockerfile, error) {
	parsed, err := parser.Parse(bytes.NewReader(data))
	if err != nil {
		return nil, err
	}

	stages, globals, err := instructions.Parse(parsed.AST, nil)
	if err != nil {
		return nil, err
	}

	d := &dockerfile{kit: k, file: file, stages: stages, lex: shell.NewLex(parsed.EscapeToken), global: map[string]string{}}

	for _, a := range globals {
		for _, kv := range a.Args {
			if kv.Value != nil {
				d.global[kv.Key] = d.expand(*kv.Value, d.global)
			}
		}
	}

	return d, nil
}

// line is the first line of a location, or 1 when BuildKit gives none.
func line(location []parser.Range) int {
	if len(location) == 0 || location[0].Start.Line < 1 {
		return 1
	}

	return location[0].Start.Line
}

// dockerfile is one run of the kit's own checks over a Dockerfile.
type dockerfile struct {
	kit      *Kit
	file     string
	stages   []instructions.Stage
	lex      *shell.Lex
	global   map[string]string
	findings []Finding
}

func (d *dockerfile) report(rule string, at int, what string) {
	r := d.kit.own(rule)
	if r.State == stateOn {
		d.findings = append(d.findings, Finding{File: d.file, Line: at, Rule: rule, Message: what + ": " + r.Message})
	}
}

// expand expands the variables in word with the values in env, as BuildKit
// does. A variable env does not hold expands to nothing.
func (d *dockerfile) expand(word string, env map[string]string) string {
	pairs := make([]string, 0, len(env))
	for key, value := range env {
		pairs = append(pairs, key+"="+value)
	}

	out, _, err := d.lex.ProcessWord(word, shell.EnvsFromSlice(pairs))
	if err != nil {
		return ""
	}

	return out
}

// isStage reports whether name names a stage before stage i, by its name or
// its index, as COPY --from and FROM may.
func (d *dockerfile) isStage(name string, i int) bool {
	if n, err := strconv.Atoi(name); err == nil {
		return n >= 0 && n < i
	}

	return slices.ContainsFunc(d.stages[:i], func(s instructions.Stage) bool { return s.Name != "" && strings.EqualFold(s.Name, name) })
}

// image checks an image a build pulls.
func (d *dockerfile) image(ref string, at int) {
	switch {
	case ref == "", strings.EqualFold(ref, "scratch"):
		// An empty name is BuildKit's to report: UndefinedArgInFrom and
		// InvalidDefaultArgInFrom.
	case !Pinned(ref):
		d.report("pinned-image", at, ref)
	}
}

// Pinned reports whether an image reference names a tag other than latest
// and a digest.
func Pinned(ref string) bool {
	named, err := reference.ParseNormalizedNamed(ref)
	if err != nil {
		return false
	}

	_, digested := named.(reference.Digested)
	tagged, isTagged := named.(reference.Tagged)

	return digested && isTagged && tagged.Tag() != "latest"
}

// stage checks the images stage i pulls: its base, and those COPY --from
// and RUN --mount from name.
func (d *dockerfile) stage(i int) {
	s := d.stages[i]
	env := d.env(i, len(s.Commands))

	if base := d.expand(s.BaseName, d.global); !d.isStage(base, i) {
		d.image(base, line(s.Location))
	}

	for _, cmd := range s.Commands {
		var from []string

		switch c := cmd.(type) {
		case *instructions.CopyCommand:
			from = append(from, c.From)
		case *instructions.RunCommand:
			for _, m := range instructions.GetMounts(c) {
				from = append(from, m.From)
			}
		}

		for _, name := range from {
			if name = d.expand(name, env); name != "" && !d.isStage(name, len(d.stages)) && name != "context" {
				d.image(name, line(cmd.Location()))
			}
		}
	}
}

// env returns the variables of stage i before its command n: the global
// arguments it declares again, its own arguments and its ENV, in order.
func (d *dockerfile) env(i, n int) map[string]string {
	env := map[string]string{}

	for _, cmd := range d.stages[i].Commands[:n] {
		switch c := cmd.(type) {
		case *instructions.ArgCommand:
			for _, kv := range c.Args {
				if kv.Value != nil {
					env[kv.Key] = d.expand(*kv.Value, env)
				} else if v, ok := d.global[kv.Key]; ok {
					env[kv.Key] = v
				}
			}
		case *instructions.EnvCommand:
			for _, kv := range c.Env {
				env[kv.Key] = d.expand(kv.Value, env)
			}
		}
	}

	return env
}

// deployed returns the stages a build deploys: the last, which a build with
// no --target makes, and the named ones. A name no stage has is a finding:
// the build that names it fails.
func (d *dockerfile) deployed(names []string) []int {
	if len(d.stages) == 0 {
		return nil
	}

	stages := []int{len(d.stages) - 1}

	for _, name := range names {
		i := slices.IndexFunc(d.stages, func(s instructions.Stage) bool { return s.Name != "" && strings.EqualFold(s.Name, name) })

		switch {
		case i < 0:
			d.report("final-user", 1, "no stage named "+name+" to deploy")
		case !slices.Contains(stages, i):
			stages = append(stages, i)
		}
	}

	return stages
}

// parent returns the earlier stage that stage i builds on, or -1 when it
// builds on an image.
func (d *dockerfile) parent(i int) int {
	base := d.expand(d.stages[i].BaseName, d.global)

	if n, err := strconv.Atoi(base); err == nil && n >= 0 && n < i {
		return n
	}

	return slices.IndexFunc(d.stages[:i], func(o instructions.Stage) bool { return o.Name != "" && strings.EqualFold(o.Name, base) })
}

// user checks the user a deployed stage runs as: its last USER, or that of
// the stage it builds on when it has none.
func (d *dockerfile) user(stage int) {
	what := "the final stage"
	if stage != len(d.stages)-1 {
		what = "stage " + d.stages[stage].Name
	}

	for i := stage; i >= 0; i = d.parent(i) {
		for n, cmd := range slices.Backward(d.stages[i].Commands) {
			if u, ok := cmd.(*instructions.UserCommand); ok {
				if !nonRoot(d.expand(u.User, d.env(i, n))) {
					d.report("final-user", line(u.Location()), what+" runs as USER "+u.User)
				}

				return
			}
		}
	}

	d.report("final-user", line(d.stages[stage].Location), what+" sets no USER")
}

// nonRoot reports whether a USER value names a numeric user other than root.
// The group, after a colon, may be any.
func nonRoot(user string) bool {
	uid, _, _ := strings.Cut(user, ":")

	n, err := strconv.ParseUint(uid, 10, 32)

	return err == nil && n != 0
}

// timezone checks that a deployed stage does not set ENV TZ to a non-UTC
// timezone (walking inherited parent stages). Unset TZ defaults to UTC in
// Linux/distroless images; explicit UTC/Etc/UTC/UTC0/GMT/GMT0 values pass.
func (d *dockerfile) timezone(stage int) {
	what := "the final stage"
	if stage != len(d.stages)-1 {
		what = "stage " + d.stages[stage].Name
	}

	for i := stage; i >= 0; i = d.parent(i) {
		for n, cmd := range slices.Backward(d.stages[i].Commands) {
			envCmd, ok := cmd.(*instructions.EnvCommand)
			if !ok {
				continue
			}

			for _, kv := range slices.Backward(envCmd.Env) {
				if kv.Key != "TZ" {
					continue
				}

				val := strings.TrimSpace(d.expand(kv.Value, d.env(i, n)))
				if !isUTCTimezone(val) {
					d.report("utc-timezone", line(envCmd.Location()), what+" sets ENV TZ="+val)
				}

				return
			}
		}
	}
}

func isUTCTimezone(tz string) bool {
	switch strings.ToUpper(strings.TrimPrefix(tz, ":")) {
	case "UTC", "ETC/UTC", "UTC0", "GMT", "GMT0", "ETC/GMT", "ETC/GMT+0", "ETC/GMT-0", "ETC/GMT0", "Z":
		return true
	default:
		return false
	}
}

// Dockerignore checks that the build of a Dockerfile reads an ignore file:
// <Dockerfile>.dockerignore beside it, or a .dockerignore in its folder or a
// folder above it. has reports whether the repository has a file.
func (k *Kit) Dockerignore(file string, has func(string) bool) []Finding {
	if has(file + ".dockerignore") {
		return nil
	}

	for dir := path.Dir(file); ; dir = path.Dir(dir) {
		if has(path.Join(dir, ".dockerignore")) {
			return nil
		}

		if dir == "." || dir == "/" {
			break
		}
	}

	r := k.own("dockerignore")
	if r.State != stateOn {
		return nil
	}

	return []Finding{{File: file, Line: 1, Rule: r.Rule, Message: "no .dockerignore for its build: " + r.Message}}
}

// buildError is the finding for a Dockerfile BuildKit cannot read or build.
func (k *Kit) buildError(file string, err error) Finding {
	at := 1

	var located interface{ Location() []parser.Range }
	if errors.As(err, &located) {
		at = line(located.Location())
	}

	return Finding{File: file, Line: at, Rule: "dockerfile-build", Message: err.Error() + ": " + k.own("dockerfile-build").Message}
}
