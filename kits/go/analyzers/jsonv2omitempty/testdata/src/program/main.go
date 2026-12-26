package main

import "encoding/json/v2"

// Settings is only decoded, and no other package can encode a type of main.
type Settings struct {
	Limit int `json:"limit,omitempty"`
}

func main() {
	var s Settings
	_ = json.Unmarshal([]byte("{}"), &s)
}
