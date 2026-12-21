// Package attribute is a stub of OpenTelemetry v1.48.0.
package attribute

type Key string

type KeyValue struct {
	Key   Key
	Value any
}

func (k Key) String(v string) KeyValue { return KeyValue{k, v} }

func String(k, v string) KeyValue { return KeyValue{Key(k), v} }

func Int(k string, v int) KeyValue { return KeyValue{Key(k), v} }
