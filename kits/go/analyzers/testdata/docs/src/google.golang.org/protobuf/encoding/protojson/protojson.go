package protojson

import "google.golang.org/protobuf/reflect/protoreflect"

func Marshal(m interface{ ProtoReflect() protoreflect.Message }) ([]byte, error) { return nil, nil }
