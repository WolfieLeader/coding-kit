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

func goodOwnJSON(e *pb.Event, n *pb.Note, data []byte) error {
	if _, err := json.Marshal(e); err != nil {
		return err
	}

	if _, err := jsonv2.Marshal(n); err != nil {
		return err
	}

	return json.Unmarshal(data, e)
}

// encoding/json v1 does not call MarshalJSONTo.
func badV1Note(n *pb.Note) error {
	_, err := json.Marshal(n) // want "a protobuf message goes through"

	return err
}
