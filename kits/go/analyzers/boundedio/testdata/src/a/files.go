package a

import (
	"compress/gzip"
	"io"
	"io/fs"
	"net/http"
	"os"
)

// An upload that went to a temporary file first is still an upload.
func badTemp(w http.ResponseWriter, r *http.Request, out io.Writer) error {
	tmp, err := os.CreateTemp("", "restore-*")
	if err != nil {
		return err
	}

	if _, err := io.Copy(tmp, http.MaxBytesReader(w, r.Body, 1<<20)); err != nil {
		return err
	}

	gz, err := gzip.NewReader(tmp)
	if err != nil {
		return err
	}

	_, err = io.Copy(out, gz) // want `unbounded read of \*gzip.Reader`

	return err
}

// A job that unpacks what a handler saved.
func badPath(uploaded string) ([]byte, error) {
	f, err := os.Open(uploaded)
	if err != nil {
		return nil, err
	}

	gz, err := gzip.NewReader(f)
	if err != nil {
		return nil, err
	}

	return io.ReadAll(gz) // want `unbounded read of \*gzip.Reader`
}

type object struct{ io.Reader }

func (object) Stat() (fs.FileInfo, error) { return nil, nil }

// An object of a bucket has a Stat too.
func badObject(o object) ([]byte, error) {
	gz, err := gzip.NewReader(o)
	if err != nil {
		return nil, err
	}

	return io.ReadAll(gz) // want `unbounded read of \*gzip.Reader`
}
