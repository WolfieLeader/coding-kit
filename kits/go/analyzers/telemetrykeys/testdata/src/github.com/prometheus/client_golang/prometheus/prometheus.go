// Package prometheus is a stub of client_golang v1.25.0.
package prometheus

type CounterOpts struct{ Name string }

type CounterVec struct{}

func NewCounterVec(opts CounterOpts, labelNames []string) *CounterVec { return nil }

type Registerer interface{}
