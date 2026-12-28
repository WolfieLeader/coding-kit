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

// A dependency that never answers until its file is there, and a route that reads what it is sent.
const (
	dependency = `
		"files": func(ctx context.Context) error {
			if _, err := os.Stat("dependency"); err != nil {
				<-ctx.Done()

				return ctx.Err()
			}

			return nil
		},
`
	formRoute = `
	mux.HandleFunc("POST /form", func(w http.ResponseWriter, r *http.Request) {
		if err := r.ParseForm(); err != nil {
			w.WriteHeader(http.StatusRequestEntityTooLarge)
		}
	})
`
)

// startService runs the program in dir, and returns it with the address that it listens on.
func startService(t *testing.T, dir string) (*exec.Cmd, string) {
	t.Helper()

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
	app.Dir = dir
	app.Env = append(os.Environ(), "LISTEN_ADDR="+addr)

	if err := app.Start(); err != nil {
		t.Fatalf("start the template: %v", err)
	}

	return app, addr
}

// ask returns the status of the answer. It tries again while the program doesn't listen yet.
func ask(t *testing.T, method, url, body string) int {
	t.Helper()

	client := &http.Client{Timeout: 5 * time.Second}

	for deadline := time.Now().Add(10 * time.Second); time.Now().Before(deadline); {
		req, err := http.NewRequestWithContext(t.Context(), method, url, strings.NewReader(body))
		if err != nil {
			t.Fatalf("make the request: %v", err)
		}

		req.Header.Set("Content-Type", "application/x-www-form-urlencoded")

		if res, err := client.Do(req); err == nil {
			_ = res.Body.Close()

			return res.StatusCode
		}
	}

	t.Fatalf("the template never answered on %s", url)

	return 0
}

func TestServiceTemplateFinishesRequestsOnSIGTERM(t *testing.T) {
	t.Parallel()

	app, addr := startService(t, writeService(t, slowRoute))

	if status := ask(t, http.MethodGet, "http://"+addr+"/slow", ""); status != http.StatusNoContent {
		t.Errorf("a request in flight at SIGTERM got %d, want %d", status, http.StatusNoContent)
	}

	if err := app.Wait(); err != nil {
		t.Errorf("the program didn't stop cleanly: %v", err)
	}
}

// TestServiceTemplateHoldsItsGates fails when a service that can't reach what it needs says that it is ready, and
// when a caller can send a body of any size.
func TestServiceTemplateHoldsItsGates(t *testing.T) {
	t.Parallel()

	dir := writeService(t, formRoute)
	main := filepath.Join(dir, "main.go")

	code, err := os.ReadFile(main)
	if err != nil {
		t.Fatal(err)
	}

	const checks = "checks := map[string]func(context.Context) error{\n"
	if !strings.Contains(string(code), checks) {
		t.Fatalf("the template doesn't have %q", checks)
	}

	writeFile(t, main, strings.Replace(string(code), checks, checks+dependency, 1))

	_, addr := startService(t, dir)

	if status := ask(t, http.MethodGet, "http://"+addr+"/readyz", ""); status != http.StatusServiceUnavailable {
		t.Errorf("/readyz said %d while a dependency didn't answer, want %d", status, http.StatusServiceUnavailable)
	}

	if status := ask(t, http.MethodGet, "http://"+addr+"/healthz", ""); status != http.StatusOK {
		t.Errorf("/healthz said %d, want %d: a restart doesn't bring a dependency back", status, http.StatusOK)
	}

	writeFile(t, filepath.Join(dir, "dependency"), "")

	if status := ask(t, http.MethodGet, "http://"+addr+"/readyz", ""); status != http.StatusOK {
		t.Errorf("/readyz said %d with every dependency there, want %d", status, http.StatusOK)
	}

	for size, want := range map[int]int{1 << 10: http.StatusOK, 2 << 20: http.StatusRequestEntityTooLarge} {
		if status := ask(t, http.MethodPost, "http://"+addr+"/form", "a="+strings.Repeat("a", size)); status != want {
			t.Errorf("a body of %d bytes got %d, want %d", size, status, want)
		}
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
