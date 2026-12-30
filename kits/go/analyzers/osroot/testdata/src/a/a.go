// Package a opens files whose name comes with a request.
package a

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"path"
	"path/filepath"
	"slices"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/gofiber/fiber/v2"
)

const dir = "/srv/files"

var errNoFile = errors.New("no such file")

type upload struct {
	Name string `json:"name"`
	Size int    `json:"size"`
}

// What gosec's G703 doesn't follow: a decoded body.
func decoded(r *http.Request, data []byte) error {
	var in upload
	if err := json.NewDecoder(io.LimitReader(r.Body, 1<<20)).Decode(&in); err != nil {
		return err
	}
	if err := os.WriteFile(filepath.Join(dir, in.Name), data, 0o600); err != nil { // want `the caller picks this path, and \.\./\.\./etc/passwd leads out of the folder: open the folder with os\.OpenRoot, and call WriteFile on that os\.Root, which can't leave it`
		return err
	}

	return os.Remove(dir + "/" + in.Name) // want `call Remove on that os.Root`
}

func eachCall(r *http.Request) {
	name := r.PathValue("name")
	_, _ = os.Open(filepath.Join(dir, name))                                    // want `call Open on that os.Root`
	_, _ = os.ReadFile(path.Join(dir, r.FormValue("name")))                     // want `call ReadFile on`
	_, _ = os.Create(filepath.Clean(dir + "/" + name))                          // want `call Create on`
	_, _ = os.OpenFile(filepath.Join(dir, name+".json"), os.O_RDWR, 0o600)      // want `call OpenFile on`
	_, _ = os.Stat(filepath.Join(dir, r.Header.Get("X-Tenant"), "config.json")) // want `call Stat on`
	_ = os.MkdirAll(filepath.Join(dir, name), 0o700)                            // want `call MkdirAll on`
	_ = os.Rename(filepath.Join(dir, name), filepath.Join(dir, "old"))          // want `call Rename on`
	_ = os.Rename("/tmp/new", filepath.Join(dir, name))                         // want `call Rename on`
	_, _ = os.ReadFile(filepath.Clean("/" + name))                              // want `call ReadFile on`
}

func gins(c *gin.Context) {
	_, _ = os.Open(filepath.Join(dir, c.Param("name"))) // want `call Open on`
	_, _ = os.Open(c.GetString("path"))                 // a middleware put it there
}

func fibers(c *fiber.Ctx) error {
	_, err := os.ReadFile(filepath.Join(dir, c.Params("name"))) // want `call ReadFile on`

	return err
}

// It also lets /srv/files-secret in.
func neighbours(r *http.Request) ([]byte, error) {
	file := filepath.Join(dir, r.FormValue("name"))
	if !strings.HasPrefix(file, dir) {
		return nil, errNoFile
	}

	return os.ReadFile(file) // want `call ReadFile on`
}

func asksTooLate(r *http.Request) ([]byte, error) {
	name := r.FormValue("name")
	data, err := os.ReadFile(filepath.Join(dir, name)) // want `call ReadFile on`
	if !filepath.IsLocal(name) {
		return nil, errNoFile
	}

	return data, err
}

func inRoot(r *http.Request, root *os.Root) (*os.File, error) {
	if _, err := root.Stat(r.FormValue("name")); err != nil {
		return nil, err
	}

	return root.Open(r.FormValue("name"))
}

// The settings, a flag and the caller of a function are not the request.
func operator(settings upload, args []string) ([]byte, error) {
	if len(args) > 1 {
		return os.ReadFile(args[1])
	}
	if file := os.Getenv("CONFIG"); file != "" {
		return os.ReadFile(file)
	}

	return os.ReadFile(filepath.Join(dir, settings.Name))
}

func number(r *http.Request, sizes map[string]int) ([]byte, error) {
	file := "small"
	if sizes[r.FormValue("size")] > 100 {
		file = "large"
	}

	return os.ReadFile(filepath.Join(dir, file))
}

func known(r *http.Request) ([]byte, error) {
	name := r.FormValue("name")
	if !slices.Contains([]string{"terms.md", "privacy.md"}, name) {
		return nil, errNoFile
	}

	return os.ReadFile(filepath.Join(dir, name))
}

// The last part of a path has no slash in it.
func lastPart(r *http.Request) error {
	if _, err := os.Open(filepath.Join(dir, filepath.Base(r.FormValue("name")))); err != nil {
		return err
	}
	name := path.Base(r.URL.Path)
	if _, err := os.Open(dir + "/" + name); err != nil {
		return err
	}
	// mime/multipart has done it already.
	_, header, err := r.FormFile("file")
	if err != nil {
		return err
	}
	_, err = os.Create(filepath.Join(dir, header.Filename))

	return err
}

// No .. is left of a path that starts at its root.
func rooted(r *http.Request) ([]byte, error) {
	if _, err := os.Stat(filepath.Join(dir, path.Clean("/"+r.FormValue("name")))); err != nil {
		return nil, err
	}

	return os.ReadFile(filepath.Join(dir, path.Join("/", r.FormValue("name"))))
}

func checked(r *http.Request) ([]byte, error) {
	name := r.FormValue("name")
	if filepath.IsLocal(name) {
		return os.ReadFile(filepath.Join(dir, name))
	}
	if !strings.Contains(name, "..") {
		return os.ReadFile(filepath.Join(dir, name))
	}

	file := filepath.Join(dir, name)
	if strings.HasPrefix(file, dir+string(filepath.Separator)) {
		return os.ReadFile(file)
	}
	if strings.HasPrefix(file, "/srv/files/") {
		return os.ReadFile(file)
	}

	rel, err := filepath.Rel(dir, file)
	if err != nil || strings.HasPrefix(rel, "..") {
		return nil, errNoFile
	}

	return os.ReadFile(file)
}

func localized(r *http.Request) ([]byte, error) {
	name, err := filepath.Localize(r.FormValue("name"))
	if err != nil {
		return nil, err
	}

	return os.ReadFile(filepath.Join(dir, name))
}

func pair() (string, []byte, os.FileMode) { return "", nil, 0 }

func filledByOne() error { return os.WriteFile(pair()) }

// A text on its way to the path.
func reshaped(r *http.Request, open func(string) string) {
	name := r.FormValue("name")
	_, _ = os.Open(string([]byte(name)))                                     // want `call Open on`
	_, _ = os.Open(dir + "/" + strings.TrimPrefix(name, "/"))                // want `call Open on`
	_, _ = os.Open(filepath.Join(dir, strings.ToLower(filepath.Base(name)))) // a last part is still one
	_, _ = os.Open(open(name))
	if open(name) == "" || strings.EqualFold(name, "..") {
		_, _ = os.Open(name) // want `call Open on`
	}
	if func(string) bool { return true }(name) {
		_, _ = os.Open(name)
	}
}

// What opens a folder, or changes one, has a method on os.Root too.
func otherCalls(w http.ResponseWriter, r *http.Request) {
	tenant := filepath.Join(dir, r.FormValue("tenant"))
	_, _ = os.OpenRoot(tenant)                                    // want `open the folder with os\.OpenRoot, and call OpenRoot on that os\.Root, which can't leave it`
	_ = os.DirFS(tenant)                                          // want `and call OpenRoot on that os\.Root and FS on what it returns, which can't leave it`
	http.ServeFile(w, r, filepath.Join(dir, r.FormValue("name"))) // want `and call http\.ServeFileFS with the FS of that os\.Root, which can't leave it`
	_ = os.Chmod(tenant, 0o700)                                   // want `call Chmod on`
	_ = os.Chown(tenant, 1, 1)                                    // want `call Chown on`
	_ = os.Lchown(tenant, 1, 1)                                   // want `call Lchown on`
	_ = os.Chtimes(tenant, time.Time{}, time.Time{})              // want `call Chtimes on`
	_ = os.Link(tenant, dir)                                      // want `call Link on`
	_ = os.Symlink(dir, tenant)                                   // want `call Symlink on`
	_, _ = os.Readlink(tenant)                                    // want `call Readlink on`
}

// ServeFile answers 400 when the path of the address has a .. in it.
func serves(w http.ResponseWriter, r *http.Request) {
	http.ServeFile(w, r, filepath.Join(dir, r.URL.Path))
	http.ServeFile(w, r, dir+"/"+r.PathValue("name"))
	http.ServeFile(w, r, r.URL.Path) // want `call http.ServeFileFS with`
	from, err := url.Parse(r.FormValue("from"))
	if err == nil {
		http.ServeFile(w, r, filepath.Join(dir, from.Path)) // want `call http.ServeFileFS with`
	}
}

// /etc/passwd has no .. in it.
func noDots(r *http.Request) error {
	name := r.FormValue("name")
	if strings.Contains(name, "..") {
		return errNoFile
	}

	_, _ = os.ReadFile(name)                          // want `call ReadFile on`
	_, _ = os.ReadFile(filepath.Join(name, "passwd")) // want `call ReadFile on`
	_, _ = os.ReadFile(filepath.Join("", name))       // want `call ReadFile on`
	_, _ = os.ReadFile("/" + name)                    // want `call ReadFile on`
	_, _ = os.ReadFile(fmt.Sprintf("%s.json", name))  // want `call ReadFile on`
	_, _ = os.ReadFile(fmt.Sprintf("/%s.json", name)) // want `call ReadFile on`
	_, _ = os.ReadFile(fmt.Sprintf("/srv/files/%s", name))
	_, _ = os.ReadFile(fmt.Sprintf("%s/%s.json", dir, name))
	_, err := os.ReadFile(dir + "/" + name + ".json")

	return err
}

// The check is of another part of the name than the one that is opened.
func otherPart(r *http.Request, known map[string]bool) ([]byte, error) {
	name := r.FormValue("name")
	base := filepath.Base(name)
	if filepath.IsLocal(base) && known[base] {
		if data, err := os.ReadFile(filepath.Join(dir, base)); err == nil {
			return data, nil
		}

		return os.ReadFile(filepath.Join(dir, name)) // want `call ReadFile on`
	}
	switch filepath.Ext(name) {
	case ".png", ".jpg":
		return os.ReadFile(filepath.Join(dir, name)) // want `call ReadFile on`
	}
	if !filepath.IsLocal(name) {
		return nil, errNoFile
	}
	name = r.FormValue("other")

	return os.ReadFile(filepath.Join(dir, name)) // want `call ReadFile on`
}

// The same name, on another way to it.
func samePart(r *http.Request, known map[string]bool) ([]byte, error) {
	name := r.FormValue("name")
	if known[strings.ToLower(name)] {
		return os.ReadFile(filepath.Join(dir, r.FormValue("name")))
	}
	if filepath.IsLocal(r.FormValue("name")) {
		return os.ReadFile(filepath.Join(dir, name))
	}
	file := filepath.Join(dir, name)
	if clean := filepath.Clean(file); strings.HasPrefix(clean, dir+"/") {
		return os.ReadFile(file)
	}
	if !known[name] {
		name = "terms.md"
	}

	return os.ReadFile(filepath.Join(dir, name))
}

// filepath.Base("..") is "..", so this is the folder above.
func lastPartOfFolder(w http.ResponseWriter, r *http.Request) error {
	name := filepath.Base(r.FormValue("name"))
	_, header, err := r.FormFile("file")
	if err != nil {
		return err
	}
	_ = os.RemoveAll(filepath.Join(dir, name))                             // want `call RemoveAll on`
	_ = os.RemoveAll(filepath.Join(dir, strings.ToLower(header.Filename))) // want `call RemoveAll on`
	_ = os.Rename(filepath.Join(dir, name), filepath.Join(dir, "old"))     // want `call Rename on`
	_ = os.Chmod(filepath.Join(dir, name), 0o700)                          // want `call Chmod on`
	_, _ = os.OpenRoot(filepath.Join(dir, name))                           // want `call OpenRoot on`
	http.ServeFile(w, r, filepath.Join(dir, name))                         // want `call http.ServeFileFS with`
	_, _ = os.ReadDir(filepath.Join(dir, name))                            // want `call fs.ReadDir with the FS of`
	if name == ".." {
		return errNoFile
	}
	_, _ = os.ReadDir(filepath.Join(dir, name))
	_ = os.Truncate(filepath.Join(dir, name), 0)

	return os.RemoveAll(filepath.Join(dir, name)) // want `the caller can pick the folder itself, with a name such as \. or a/\.\., and RemoveAll deletes it with all that is in it: go on only when strings\.HasPrefix\(file, dir\+"/"\) holds for the joined path`
}

func moreCalls(r *http.Request) {
	name := r.PathValue("name")
	_, _ = os.ReadDir(filepath.Join(dir, name))  // want `call fs.ReadDir with the FS of that os.Root`
	_ = os.Truncate(filepath.Join(dir, name), 0) // want `call OpenFile on that os.Root and Truncate on what it returns`
}

// Each of these lets a name through that filepath.Join turns into dir.
func removesTheFolder(r *http.Request) {
	name := r.PathValue("name")
	if strings.Contains(name, "..") {
		return
	}
	_ = os.RemoveAll(filepath.Join(dir, name))                 // want `the caller can pick the folder itself`
	_ = os.RemoveAll(dir + "/" + name)                         // want `the caller can pick the folder itself`
	_ = os.RemoveAll(filepath.Join(dir, path.Clean("/"+name))) // want `the caller can pick the folder itself`
	_ = os.RemoveAll(fmt.Sprintf("%s/%s", dir, name))          // want `the caller can pick the folder itself`
	if name == "" || name == "." {                             // "./" and "/"
		return
	}
	_ = os.RemoveAll(filepath.Join(dir, name)) // want `the caller can pick the folder itself`
}

func removesTheFolderByLocalName(r *http.Request) {
	name := r.PathValue("name")
	if !filepath.IsLocal(name) || name == "." { // "a/.."
		return
	}
	_ = os.RemoveAll(filepath.Join(dir, name)) // want `the caller can pick the folder itself`

	local, err := filepath.Localize(r.PathValue("file"))
	if err != nil {
		return
	}
	_ = os.RemoveAll(filepath.Join(dir, local)) // want `the caller can pick the folder itself`

	base := filepath.Base(r.PathValue("base"))
	if base == "." || base == ".." { // "/"
		return
	}
	_ = os.RemoveAll(filepath.Join(dir, base)) // want `the caller can pick the folder itself`
}

func removesTheFolderByRel(r *http.Request) {
	file := filepath.Join(dir, r.PathValue("name"))
	rel, err := filepath.Rel(dir, file)
	if err != nil || strings.HasPrefix(rel, "..") {
		return
	}
	_ = os.RemoveAll(file) // want `the caller can pick the folder itself`
	if rel == "." {
		return
	}
	_ = os.RemoveAll(file)
}

func removesBelow(r *http.Request) {
	name := r.PathValue("name")
	file := filepath.Join(dir, name)
	if strings.HasPrefix(file, dir+"/") {
		_ = os.RemoveAll(file)
	}
	if !filepath.IsLocal(name) {
		return
	}
	_ = os.RemoveAll(filepath.Join(dir, "user-"+name))
	_ = os.RemoveAll(filepath.Join(dir, name+".d"))
	_ = os.RemoveAll(filepath.Join(dir, name, "cache"))
	_ = os.RemoveAll(fmt.Sprintf("%s/%s.d", dir, name))
	_ = os.Remove(filepath.Join(dir, name)) // refuses a folder that holds something
	if file != dir {
		_ = os.RemoveAll(file)
	}
	if filepath.Clean(name) == "." {
		return
	}
	_ = os.RemoveAll(filepath.Join(dir, name))
}

func removesUploads(r *http.Request) error {
	_, header, err := r.FormFile("file")
	if err != nil || header.Filename == ".." {
		return err
	}
	_ = os.RemoveAll(filepath.Join(dir, header.Filename)) // want `the caller can pick the folder itself`
	name := strings.ToLower(header.Filename)
	if name == "." || name == ".." || name == string(filepath.Separator) {
		return errNoFile
	}

	return os.RemoveAll(filepath.Join(dir, name))
}

func removesBelowByCleanName(r *http.Request, known map[string]bool) {
	base := filepath.Base(r.PathValue("base"))
	switch base {
	case ".", "..", "/":
		return
	}
	_ = os.RemoveAll(filepath.Join(dir, base))

	local, err := filepath.Localize(r.PathValue("file"))
	if err != nil || local == "." {
		return
	}
	_ = os.RemoveAll(filepath.Join(dir, local))

	rooted := path.Clean("/" + r.PathValue("rooted"))
	if rooted == "/" {
		return
	}
	_ = os.RemoveAll(filepath.Join(dir, rooted))

	if name := r.PathValue("name"); known[name] {
		_ = os.RemoveAll(filepath.Join(dir, name))
	}
}

// The slash is in the variable.
func heldPrefix(r *http.Request, base string) ([]byte, error) {
	prefix := base + string(filepath.Separator)
	file := filepath.Join(base, r.FormValue("name"))
	if !strings.HasPrefix(file, prefix) {
		return nil, errNoFile
	}

	return os.ReadFile(file)
}
