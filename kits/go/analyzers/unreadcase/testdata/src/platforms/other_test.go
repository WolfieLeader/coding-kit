//go:build neverbuilt

package platforms

import "testing"

func TestThere(t *testing.T) {
	for _, tt := range tests {
		t.Log(tt.want)
	}
}
