package docker

import (
	"os"
	"regexp"
	"slices"
	"testing"

	"github.com/WolfieLeader/coding-kit/internal/ruledocs"
)

// TestDocs: the script reports each bad example of RULES.md, by its own check
// alone, and hadolint and BuildKit report none. Nothing reports a good one.
func TestDocs(t *testing.T) {
	t.Parallel()

	names := map[string]string{"dockerfile": "Dockerfile", "yaml": "compose.yaml"}

	for _, e := range ruledocs.Read(t, Named(load(t).Own, stateOn), names) {
		t.Run(e.Name, func(t *testing.T) {
			t.Parallel()

			dir := t.TempDir()
			write(t, dir, e.Files)

			if _, has := e.Files[".dockerignore"]; !has && e.Rule != "dockerignore" {
				write(t, dir, map[string]string{".dockerignore": "*\n!server\n"})
			}

			got := script(t, dir)
			if file, has := e.Files["Dockerfile"]; has {
				bk := buildKit(t, "Dockerfile", []byte(file))
				// secret-arg-env intentionally mirrors BuildKit's SecretsUsedInArgOrEnv statically.
				if e.Rule == "secret-arg-env" && len(e.Want) > 0 {
					bk = slices.DeleteFunc(bk, func(f finding) bool { return f.rule == "SecretsUsedInArgOrEnv" })
				}
				got = slices.Concat(got, hadolint(t, dir, "Dockerfile"), bk)
			}

			if !slices.Equal(rules(got), e.Want) {
				t.Errorf("got %v, want %v", got, e.Want)
			}
		})
	}
}

func TestRuleSeverity(t *testing.T) {
	t.Parallel()

	data, err := os.ReadFile("RULES.md")
	if err != nil {
		t.Fatal(err)
	}

	for _, name := range Named(load(t).Own, stateOn) {
		section := regexp.MustCompile(`(?m)^## ` + regexp.QuoteMeta(name) + `

\*\*Severity:\*\* (🔴 Critical|🟠 High|🟡 Medium|⚪ Low)$`)
		if !section.Match(data) {
			t.Errorf("%s: missing severity", name)
		}
	}
}
