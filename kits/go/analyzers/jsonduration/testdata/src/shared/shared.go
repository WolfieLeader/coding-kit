// Package shared holds the options of a whole project.
package shared

import (
	"encoding/json/v2"
	"strconv"
	"time"
)

var Marshalers = json.MarshalFunc(func(d time.Duration) ([]byte, error) {
	return strconv.AppendInt(nil, d.Milliseconds(), 10), nil
})

var Unmarshalers = json.UnmarshalFunc(func(data []byte, d *time.Duration) error {
	ms, err := strconv.ParseInt(string(data), 10, 64)
	*d = time.Duration(ms) * time.Millisecond

	return err
})

var Options = json.JoinOptions(json.WithMarshalers(Marshalers), json.WithUnmarshalers(Unmarshalers))

func All() []json.Options { return []json.Options{Options} }
