# osroot

Open a file that a request names through an `os.Root`.

**Severity:** 🟠 High · **Stack:** Security · **Runs:** Always

## Why

`../../etc/passwd` walks out of the folder that it is joined to, and `filepath.Join` helps it. A check of the name is easy to get wrong, and says nothing about a symbolic link in the folder. An `os.Root` can't leave its folder, whatever the name is.

## ❌ Bad

```go
import (
	"encoding/json"
	"net/http"
	"os"
	"path/filepath"
)

func save(w http.ResponseWriter, r *http.Request, data []byte) error {
	var in struct{ Name string }
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<20)).Decode(&in); err != nil {
		return err
	}

	return os.WriteFile(filepath.Join("/srv/files", in.Name), data, 0o600)
}
```

It also lets `/srv/files-secret` in:

```go
import (
	"net/http"
	"os"
	"path/filepath"
	"strings"
)

func read(r *http.Request) ([]byte, error) {
	file := filepath.Join("/srv/files", r.PathValue("name"))
	if !strings.HasPrefix(file, "/srv/files") {
		return nil, os.ErrNotExist
	}

	return os.ReadFile(file)
}
```

`RemoveAll` deletes `/srv/files` when the name is `a/..`:

```go
import (
	"net/http"
	"os"
	"path/filepath"
)

func remove(r *http.Request) error {
	name := r.FormValue("name")
	if !filepath.IsLocal(name) || name == "." {
		return os.ErrNotExist
	}

	return os.RemoveAll(filepath.Join("/srv/files", name))
}
```

## ✅ Good

Open the folder once, when the program starts:

```go
import (
	"net/http"
	"os"
)

type files struct{ root *os.Root }

func open(dir string) (files, error) {
	root, err := os.OpenRoot(dir)

	return files{root}, err
}

func (f files) read(r *http.Request) ([]byte, error) {
	return f.root.ReadFile(r.PathValue("name"))
}
```

Delete only what is below the folder:

```go
import (
	"net/http"
	"os"
	"path/filepath"
	"strings"
)

func remove(r *http.Request) error {
	file := filepath.Join("/srv/files", r.FormValue("name"))
	if !strings.HasPrefix(file, "/srv/files/") {
		return os.ErrNotExist
	}

	return os.RemoveAll(file)
}
```

## Details

`os.Open`, `OpenFile`, `OpenRoot`, `Create`, `ReadFile`, `WriteFile`, `Stat`, `Lstat`, `ReadDir`, `Truncate`, `Mkdir`, `MkdirAll`, `Remove`, `RemoveAll`, `Rename`, `Chmod`, `Chown`, `Lchown`, `Chtimes`, `Link`, `Symlink` and `Readlink` with a path that has a part of a request in it: of `net/http`, Gin, Echo, Fiber or chi, and a field of a decoded body. Most have a method of the same name on [`os.Root`](https://pkg.go.dev/os#Root). For `ReadDir` there is `fs.ReadDir(root.FS(), name)`, and for `Truncate` the file that `root.OpenFile` returns. It also reads `os.DirFS`, for which a root has `FS()`, and `http.ServeFile`, for which there is `http.ServeFileFS(w, r, root.FS(), name)`. It follows a value through the variables of one function. `gosec`'s G703 reports some of the same, also across functions, and doesn't follow a decoded body. Where both report a line, one fix ends both.

**`RemoveAll` asks for more.** `filepath.Join(dir, name)` is `dir` itself for an empty name, `.`, `./`, `/` and `a/..`, and then every file is gone. `filepath.IsLocal` passes `.` and `a/..`, and `filepath.Base` returns `.` or `/`. The one check that covers them all is of the joined path, as in the example above. These pass too: `file != dir`, `filepath.Clean(name) != "."` behind `filepath.IsLocal(name)`, and a `filepath.Base` that is none of `.`, `..` and `/`. On an `os.Root`, run the name through `filepath.Localize` first: `root.RemoveAll(".")` is refused, but `root.RemoveAll("a/..")` empties the folder in Go 1.27, although it returns an error.

**These pass:**

- **The operator's paths:** from a flag, the environment or the settings.
- **A name of your own:** one that the function first holds against a map, a list or a function such as `isKnown(name)`.
- **A name that can't lead out:** `filepath.Localize(name)`, and `filepath.Join(dir, path.Clean("/"+name))`.
- **A last part:** `filepath.Base(name)`, and `Filename` of an uploaded file, which `mime/multipart` has cut to one. `filepath.Base("..")` is `".."`, the folder above, so a call that also works on a folder is reported until the function has ruled `".."` out: `RemoveAll`, `Chmod`, `Chown`, `Lchown`, `Chtimes`, `OpenRoot`, `DirFS`, `ReadDir`, `ServeFile`, and what `Rename` and `Symlink` get first.
- **A path that was checked first:** with `filepath.IsLocal(name)`, `strings.HasPrefix(file, dir+"/")`, or `strings.HasPrefix(rel, "..")` on what `filepath.Rel` returns. `strings.Contains(name, "..")` is enough only behind a folder of your own, as in `filepath.Join(dir, name)`: `/etc/passwd` has no `..` in it. The check has to be of the name that you open, and not of another part of it, such as `filepath.Base(name)`. A symbolic link still gets past these. An `os.Root` stops that too.
- **The path of the address in `http.ServeFile`:** `filepath.Join(dir, r.URL.Path)` or `r.PathValue("name")`. It [answers 400](https://pkg.go.dev/net/http#ServeFile) when that path has a `..` in it.
