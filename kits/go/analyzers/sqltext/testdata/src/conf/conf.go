// Package conf holds what the program's owner fills in.
package conf

import (
	"net/http"
	"path/filepath"
)

type Config struct{ Data Folders }

type Folders struct{ Root string }

func (c *Config) EventsDir() string { return filepath.Join(c.Data.Root, "events") }

func (c *Config) DirOf(name string) string { return filepath.Join(c.Data.Root, name) }

// ListOptions are of one request, whatever the name of the type says.
type ListOptions struct{ r *http.Request }

func ParseListOptions(r *http.Request) *ListOptions { return &ListOptions{r} }

func (o *ListOptions) OrderBy() string { return o.r.URL.Query().Get("sort") }

func (o *ListOptions) Table() string { return "users" }
