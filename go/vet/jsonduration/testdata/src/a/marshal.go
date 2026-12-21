package a

import (
	"encoding/json/v2"
	"time"
)

// encode marshals Config, declared in another file, with encoding/json/v2.
func encode(c Config) ([]byte, error) { return json.Marshal(c) } // want `fails at run time on Config.NoJSONTag`

// Job's untagged field is reported where v2 reaches it.
type Job struct {
	Every time.Duration
	Name  string
}

func decode(b []byte) (Job, error) {
	var j Job
	err := json.Unmarshal(b, &j) // want `fails at run time on Job.Every`

	return j, err
}

// Server never reaches v2, so its untagged field is fine.
type Server struct {
	Timeout time.Duration
}
