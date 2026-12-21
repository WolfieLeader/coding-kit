// Written by `go run ./cmd/render` from picks.yaml: one import for every path the yaml-through-json choice bans or keeps.

package yaml_through_json

import (
	_ "github.com/ghodss/yaml"   // want depguard
	_ "github.com/goccy/go-yaml" // want depguard
	_ "go.yaml.in/yaml/v2"       // want depguard
	_ "go.yaml.in/yaml/v3"       // want depguard
	_ "go.yaml.in/yaml/v4"       // want depguard
	_ "gopkg.in/yaml.v2"         // want depguard
	_ "gopkg.in/yaml.v3"         // want depguard
	_ "sigs.k8s.io/yaml"
)
