// Package kgo is a stub of franz-go's client API (v1.22.4 signatures).
package kgo

import "context"

type Record struct{ Value []byte }

type ProduceResults []ProduceResult

type ProduceResult struct {
	Record *Record
	Err    error
}

func (rs ProduceResults) FirstErr() error { return nil }

type Fetches []Fetch

type Fetch struct{}

func (fs Fetches) Err() error                           { return nil }
func (fs Fetches) Err0() error                          { return nil }
func (fs Fetches) Errors() []error                      { return nil }
func (fs Fetches) EachError(func(string, int32, error)) {}
func (fs Fetches) IsClientClosed() bool                 { return false }
func (fs Fetches) EachRecord(func(*Record))             {}
func (fs Fetches) Records() []*Record                   { return nil }
func (fs Fetches) Empty() bool                          { return true }

type Client struct{}

func (cl *Client) Produce(ctx context.Context, r *Record, promise func(*Record, error))    {}
func (cl *Client) TryProduce(ctx context.Context, r *Record, promise func(*Record, error)) {}
func (cl *Client) ProduceSync(ctx context.Context, rs ...*Record) ProduceResults           { return nil }
func (cl *Client) Flush(ctx context.Context) error                                         { return nil }
func (cl *Client) PollFetches(ctx context.Context) Fetches                                 { return nil }
func (cl *Client) PollRecords(ctx context.Context, max int) Fetches                        { return nil }
func (cl *Client) CommitRecords(ctx context.Context, rs ...*Record) error                  { return nil }
func (cl *Client) Close()                                                                  {}
func (cl *Client) CloseAllowingRebalance()                                                 {}
func (cl *Client) LeaveGroup()                                                             {}
func (cl *Client) LeaveGroupContext(ctx context.Context) error                             { return nil }

type Opt interface{}

func OnPartitionsAssigned(func(context.Context, *Client, map[string][]int32)) Opt { return nil }
func OnPartitionsRevoked(func(context.Context, *Client, map[string][]int32)) Opt  { return nil }
func OnPartitionsLost(func(context.Context, *Client, map[string][]int32)) Opt     { return nil }
