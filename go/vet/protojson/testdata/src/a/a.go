package a

import (
	"encoding/json"
	"io"

	jsonv2 "encoding/json/v2"

	"pb"
)

func bad(u *pb.User, v pb.User, w io.Writer, r io.Reader, data []byte) error {
	if _, err := json.Marshal(u); err != nil { // want "a protobuf message goes through google.golang.org/protobuf/encoding/protojson"
		return err
	}

	if err := json.Unmarshal(data, &v); err != nil { // want "a protobuf message goes through"
		return err
	}

	if err := json.NewEncoder(w).Encode(u); err != nil { // want "a protobuf message goes through"
		return err
	}

	if err := json.NewDecoder(r).Decode(u); err != nil { // want "a protobuf message goes through"
		return err
	}

	if _, err := jsonv2.Marshal(v); err != nil { // want "a protobuf message goes through"
		return err
	}

	return jsonv2.UnmarshalRead(r, u) // want "a protobuf message goes through"
}

type page struct {
	Next string `json:"next"`
}

func good(p page, w pb.Wire, data []byte) error {
	if _, err := json.Marshal(p); err != nil {
		return err
	}

	if _, err := json.Marshal(w); err != nil {
		return err
	}

	var m map[string]any

	return json.Unmarshal(data, &m)
}
