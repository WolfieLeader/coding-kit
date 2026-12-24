package a

import (
	"encoding/json"
	"encoding/json/jsontext"
	jsonv2 "encoding/json/v2"
	"io"

	"pb"
)

func badWriters(u *pb.User, w io.Writer, e *jsontext.Encoder, d *jsontext.Decoder) {
	_ = jsonv2.MarshalWrite(w, u)    // want "a protobuf message goes through"
	_ = jsonv2.MarshalEncode(e, u)   // want "a protobuf message goes through"
	_ = jsonv2.UnmarshalDecode(d, u) // want "a protobuf message goes through"
}

func parts() (io.Writer, any) { return nil, nil }

func goodWriters(w io.Writer) {
	_ = jsonv2.MarshalWrite(w, map[string]int{"a": 1})
	_ = jsonv2.MarshalWrite(w, nil)
}

func both() ([]byte, any) { return nil, nil }

func fromPair() error { return json.Unmarshal(both()) }
