package a

import "encoding/json/v2"

// encode marshals Config, declared in another file, with encoding/json/v2.
func encode(c Config) ([]byte, error) { return json.Marshal(c) }
