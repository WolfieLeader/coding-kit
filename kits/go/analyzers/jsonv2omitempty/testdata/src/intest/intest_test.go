package intest

import (
	"encoding/json/v2"
	"testing"
)

type fixture struct {
	Count int `json:"count,omitempty"` // want "omitempty does not omit zero numeric values"
}

func TestRead(t *testing.T) {
	data, err := json.Marshal(input{Limit: 3})
	if err != nil {
		t.Fatal(err)
	}

	if n, err := read(data); err != nil || n != 3 {
		t.Fatal(n, err)
	}

	if _, err := json.Marshal(fixture{Count: 1}); err != nil {
		t.Fatal(err)
	}
}

func encodeTree(t *tree) ([]byte, error) { return json.Marshal(t) }
