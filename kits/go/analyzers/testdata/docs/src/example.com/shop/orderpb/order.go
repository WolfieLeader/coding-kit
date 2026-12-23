package orderpb

import "google.golang.org/protobuf/reflect/protoreflect"

type Order struct{}

func (*Order) ProtoReflect() protoreflect.Message { return nil }
