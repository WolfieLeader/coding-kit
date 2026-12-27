package a

import "encoding/json/v2"

// A type that holds itself by another name must not be walked forever.
type node struct {
	Next *nodeAlias `json:"next,omitempty"`
	Size int        `json:"size,omitempty"` // want `omitempty does not omit zero numeric values`
}

type nodeAlias = node

func encodeNode(n *nodeAlias) ([]byte, error) { return json.Marshal(n) }

type reply struct {
	Count int `json:"count,omitempty"` // want `omitempty does not omit zero numeric values`
}

type replyAlias = reply

func fillReply(r *replyAlias) { r.Count = 1 }

type item struct {
	Left int `json:"left,omitempty"` // want `omitempty does not omit zero numeric values`
}

type items = []itemAlias

type itemAlias = item

func encodeItems(all items) ([]byte, error) { return json.Marshal(all) }

// level writes its own text, "" for the zero one, which omitempty leaves out.
type level int

func (l level) MarshalText() ([]byte, error) {
	if l == 0 {
		return nil, nil
	}

	return []byte("high"), nil
}

type shown bool

func (s *shown) MarshalJSON() ([]byte, error) { return []byte("null"), nil }

type plainLevel int

type Alert struct {
	Level level      `json:"level,omitempty"`
	Shown shown      `json:"shown,omitempty"`
	Plain plainLevel `json:"plain,omitempty"` // want `omitempty does not omit zero numeric values`
}
