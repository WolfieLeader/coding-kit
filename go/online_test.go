package kit

import (
	"archive/zip"
	"encoding/json/v2"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"slices"
	"strconv"
	"strings"
	"testing"
	"time"
	"unicode"
)

const moduleProxy = "https://proxy.golang.org/"

// TestPathsResolve asks the Go module proxy for every third-party import
// path in picks.yaml: the module it belongs to, and for a path inside a
// module, that the module's newest version has files under it. A path that
// is in no module is a typo, and a ban on a typo bans nothing. It needs the
// network, so it runs only when KIT_ONLINE is set.
func TestPathsResolve(t *testing.T) {
	t.Parallel()

	if os.Getenv("KIT_ONLINE") == "" {
		t.Skip("set KIT_ONLINE=1 to check every path against the Go module proxy")
	}

	k := load(t)
	client := &http.Client{Timeout: 15 * time.Second}

	var paths []string

	for i := range k.Picks {
		p := &k.Picks[i]

		for _, imp := range slices.Concat(p.Imports, p.Covers, p.Keep) {
			paths = append(paths, strings.TrimSuffix(imp, "$"))
		}
	}

	sem := make(chan struct{}, 8)

	for _, imp := range thirdParty(paths) {
		t.Run(imp, func(t *testing.T) {
			t.Parallel()

			sem <- struct{}{}
			defer func() { <-sem }()

			if err := resolve(t, client, imp); err != nil {
				t.Error(err)
			}
		})
	}
}

// resolve finds the module of an import path, the way the go command does:
// the path itself, then each parent. A path inside a module must be a folder
// of the module's newest version.
func resolve(t *testing.T, client *http.Client, imp string) error {
	t.Helper()

	for module := imp; module != ""; module = parent(module) {
		body, status, _ := get(t, client, moduleProxy+escape(module)+"/@latest", 0)
		if status != http.StatusOK {
			continue
		}

		if module == imp {
			return nil
		}

		var latest struct {
			Version string `json:"Version"`
		}

		if err := json.Unmarshal(body, &latest); err != nil {
			return fmt.Errorf("%s: parse the newest version of %s: %w", imp, module, err)
		}

		folder := module + "@" + latest.Version + strings.TrimPrefix(imp, module) + "/"

		names, err := zipNames(t, client, moduleProxy+escape(module)+"/@v/"+escape(latest.Version)+".zip")
		if err != nil {
			return fmt.Errorf("%s: list %s %s: %w", imp, module, latest.Version, err)
		}

		if !slices.ContainsFunc(names, func(name string) bool { return strings.HasPrefix(name, folder) }) {
			return fmt.Errorf("%s is not a folder of %s %s", imp, module, latest.Version)
		}

		return nil
	}

	return fmt.Errorf("%s is in no module the proxy knows", imp)
}

// get fetches a URL, the whole of it or only its last bytes. It returns the
// body, the status, and for a partial answer the range it covers. Transient
// transport errors are retried so a stalled proxy connection does not flake.
func get(t *testing.T, client *http.Client, url string, last int64) (body []byte, status int, covers string) {
	t.Helper()

	var err error

	for range 3 {
		var resp *http.Response

		resp, err = send(t, client, url, last)
		if err != nil {
			continue
		}

		body, readErr := io.ReadAll(resp.Body)
		if closeErr := errors.Join(readErr, resp.Body.Close()); closeErr != nil {
			err = closeErr

			continue
		}

		return body, resp.StatusCode, resp.Header.Get("Content-Range")
	}

	t.Fatalf("get %s: %v", url, err)

	return nil, 0, ""
}

func send(t *testing.T, client *http.Client, url string, last int64) (*http.Response, error) {
	t.Helper()

	req, err := http.NewRequestWithContext(t.Context(), http.MethodGet, url, http.NoBody)
	if err != nil {
		t.Fatalf("build the request for %s: %v", url, err)
	}

	if last > 0 {
		req.Header.Set("Range", "bytes=-"+strconv.FormatInt(last, 10))
	}

	return client.Do(req)
}

// zipNames lists the files of a zip without downloading it: a zip's table of
// contents is at its end, so the last part of the file is enough.
func zipNames(t *testing.T, client *http.Client, url string) ([]string, error) {
	t.Helper()

	var problem error

	for _, last := range []int64{1 << 18, 1 << 22, 1 << 26} {
		data, status, covers := get(t, client, url, last)

		// The reader needs offsets from the start of the file. A partial
		// answer says how long the whole file is: "bytes 100-199/200".
		size := int64(len(data))

		switch status {
		case http.StatusOK:
		case http.StatusPartialContent:
			_, total, _ := strings.CutLast(covers, "/")

			var err error
			if size, err = strconv.ParseInt(total, 10, 64); err != nil {
				return nil, fmt.Errorf("the size of the zip: %w", err)
			}
		default:
			return nil, fmt.Errorf("status %d", status)
		}

		archive, err := zip.NewReader(tail{data: data, start: size - int64(len(data))}, size)
		if err != nil {
			problem = err

			continue
		}

		names := make([]string, 0, len(archive.File))
		for _, file := range archive.File {
			names = append(names, file.Name)
		}

		return names, nil
	}

	return nil, problem
}

// tail is the end of a file, readable at the offsets of the whole file.
type tail struct {
	data  []byte
	start int64
}

func (f tail) ReadAt(p []byte, off int64) (int, error) {
	if off < f.start {
		return 0, fmt.Errorf("offset %d is before the downloaded part", off)
	}

	n := copy(p, f.data[min(off-f.start, int64(len(f.data))):])
	if n < len(p) {
		return n, io.EOF
	}

	return n, nil
}

// parent returns the import path without its last element, or "".
func parent(imp string) string {
	before, _, found := strings.CutLast(imp, "/")
	if !found {
		return ""
	}

	return before
}

// escape writes a module path or version the way the proxy wants it: an
// upper-case letter becomes "!" and the lower-case letter.
func escape(module string) string {
	var out strings.Builder

	for _, r := range module {
		if unicode.IsUpper(r) {
			out.WriteByte('!')
		}

		out.WriteRune(unicode.ToLower(r))
	}

	return out.String()
}
