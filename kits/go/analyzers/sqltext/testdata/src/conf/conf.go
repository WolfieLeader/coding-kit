// Package conf holds what the program's owner fills in.
package conf

import "path/filepath"

type Config struct{ Data Folders }

type Folders struct{ Root string }

func (c *Config) EventsDir() string { return filepath.Join(c.Data.Root, "events") }

func (c *Config) DirOf(name string) string { return filepath.Join(c.Data.Root, name) }
