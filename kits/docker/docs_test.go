package docker

import (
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
				got = slices.Concat(got, hadolint(t, dir, "Dockerfile"), buildKit(t, "Dockerfile", []byte(file)))
			}

			if !slices.Equal(rules(got), e.Want) {
				t.Errorf("got %v, want %v", got, e.Want)
			}
		})
	}
}
