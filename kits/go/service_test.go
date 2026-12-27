package kit

import (
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

// A route that stops the program while it answers, and fails when its request is cancelled.
const slowRoute = `
	mux.HandleFunc("GET /slow", func(w http.ResponseWriter, r *http.Request) {
		_ = syscall.Kill(os.Getpid(), syscall.SIGTERM)

		select {
		case <-time.After(300 * time.Millisecond):
			w.WriteHeader(http.StatusNoContent)
		case <-r.Context().Done():
			w.WriteHeader(http.StatusInternalServerError)
		}
	})
`

// writeService writes a module with the service template and the given code after its router.
func writeService(t *testing.T, routes string) string {
	t.Helper()

	template, err := os.ReadFile("templates/service/main.go.tmpl")
	if err != nil {
		t.Fatalf("read the template: %v", err)
	}

	const router = "mux := http.NewServeMux()\n"
	if !strings.Contains(string(template), router) {
		t.Fatalf("the template doesn't have %q", router)
	}

	dir := t.TempDir()
	writeFile(t, filepath.Join(dir, "go.mod"), "module example.com/app\n\ngo 1.27.0\n")
	writeFile(t, filepath.Join(dir, "main.go"), strings.Replace(string(template), router, router+routes, 1))

	return dir
}

func TestServiceTemplateFinishesRequestsOnSIGTERM(t *testing.T) {
	t.Parallel()

	dir := writeService(t, slowRoute)

	build := exec.CommandContext(t.Context(), "go", "build", "-o", "app", ".")
	build.Dir = dir

	if out, err := build.CombinedOutput(); err != nil {
		t.Fatalf("build the template: %v\n%s", err, out)
	}

	var listen net.ListenConfig

	free, err := listen.Listen(t.Context(), "tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatalf("find a free port: %v", err)
	}

	addr := free.Addr().String()
	if err := free.Close(); err != nil {
		t.Fatalf("free the port: %v", err)
	}

	app := exec.CommandContext(t.Context(), filepath.Join(dir, "app"))
	app.Env = append(os.Environ(), "LISTEN_ADDR="+addr)

	if err := app.Start(); err != nil {
		t.Fatalf("start the template: %v", err)
	}

	client := &http.Client{Timeout: 5 * time.Second}
	status := 0

	for deadline := time.Now().Add(10 * time.Second); status == 0 && time.Now().Before(deadline); {
		req, err := http.NewRequestWithContext(t.Context(), http.MethodGet, "http://"+addr+"/slow", http.NoBody)
		if err != nil {
			t.Fatalf("make the request: %v", err)
		}

		// Refused until the program listens.
		if res, err := client.Do(req); err == nil {
			status = res.StatusCode
			_ = res.Body.Close()
		}
	}

	if status == 0 {
		t.Fatalf("the template never answered on %s", addr)
	}

	if status != http.StatusNoContent {
		t.Errorf("a request in flight at SIGTERM got %d, want %d", status, http.StatusNoContent)
	}

	if err := app.Wait(); err != nil {
		t.Errorf("the program didn't stop cleanly: %v", err)
	}
}

// TestServiceTemplateIsLintClean fails when a repository that copies the
// template has to change it to pass the profile it copies too.
func TestServiceTemplateIsLintClean(t *testing.T) {
	for _, r := range lint(t, ProfilePath("service"), writeService(t, ""), "./...") {
		t.Errorf("%s:%d: %s", r.file, r.line, r.text)
	}
}

func TestServiceRestoresSignalsBeforeDrain(t *testing.T) {
	t.Parallel()
	code, err := os.ReadFile("templates/service/main.go.tmpl")
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(string(code), "defer stop()") || !strings.Contains(string(code), "case <-ctx.Done():\n\t\tstop()") {
		t.Error("restore default signal handling before draining and on early return")
	}
}
