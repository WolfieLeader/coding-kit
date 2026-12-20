// Package pb stands in for code protoc-gen-go writes.
package pb

import "google.golang.org/protobuf/reflect/protoreflect"

type User struct {
	DisplayName string `protobuf:"bytes,1,opt,name=display_name,json=displayName,proto3" json:"display_name,omitempty"`
}

func (x *User) ProtoReflect() protoreflect.Message { return nil }

// Wire is a plain struct that also happens to have a ProtoReflect method of
// another shape: it is no message.
type Wire struct{ Name string }

func (Wire) ProtoReflect() string { return "" }
