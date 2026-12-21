// Package pb stands in for code protoc-gen-go writes.
package pb

import (
	"encoding/json/jsontext"

	"google.golang.org/protobuf/reflect/protoreflect"
)

type User struct {
	DisplayName string `protobuf:"bytes,1,opt,name=display_name,json=displayName,proto3" json:"display_name,omitempty"`
}

func (x *User) ProtoReflect() protoreflect.Message { return nil }

// Wire is a plain struct that also happens to have a ProtoReflect method of
// another shape: it is no message.
type Wire struct{ Name string }

func (Wire) ProtoReflect() string { return "" }

// Event is a message whose own JSON methods call protojson, as some
// generators add.
type Event struct{ Name string }

func (x *Event) ProtoReflect() protoreflect.Message { return nil }

func (x *Event) MarshalJSON() ([]byte, error) { return nil, nil }

func (x *Event) UnmarshalJSON([]byte) error { return nil }

// Note marshals itself for json/v2 only.
type Note struct{ Text string }

func (x *Note) ProtoReflect() protoreflect.Message { return nil }

func (x *Note) MarshalJSONTo(*jsontext.Encoder) error { return nil }
