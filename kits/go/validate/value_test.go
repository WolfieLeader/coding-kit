package validate_test

import (
	"errors"
	"math"
	"reflect"
	"slices"
	"testing"
	"time"

	"github.com/go-playground/validator/v10"

	"github.com/WolfieLeader/coding-kit/kits/go/validate"
)

func TestParseValue(t *testing.T) {
	t.Parallel()

	v := validator.New(validator.WithRequiredStructEnabled())
	doc := map[string]any{ // as a TOML decoder makes it: int64 integers, a time.Time datetime
		"source": "web", "id": int64(7), "email": "a@example.com", "active": false, "note": nil,
		"tags": []any{"x"}, "ship": map[string]any{"city": "Haifa"},
		"lines": []any{map[string]any{"sku": "A1", "qty": int64(2)}},
		"at":    time.Date(2026, 12, 21, 10, 0, 0, 0, time.UTC),
	}
	want, err := validate.Parse[Order](v, []byte(valid))
	if err != nil {
		t.Fatalf("valid JSON: %v", err)
	}
	got, err := validate.ParseValue[Order](v, doc)
	if err != nil || !reflect.DeepEqual(got, want) {
		t.Fatalf("valid value: got %+v, %v; want %+v", got, err, want)
	}

	type Amounts struct {
		Count int64   `json:"count"`
		Ratio float64 `json:"ratio"`
	}
	for _, tt := range []struct {
		name string
		doc  map[string]any
		want []validate.Issue
	}{
		{"an int64 and a float64", map[string]any{"count": int64(1 << 62), "ratio": 0.5}, nil},
		{"whole float64 for an integer", map[string]any{"count": float64(7), "ratio": 0.5}, []validate.Issue{{Path: "/count", Code: "invalid_type"}}},
		{"float32 for an integer", map[string]any{"count": float32(3), "ratio": 0.5}, []validate.Issue{{Path: "/count", Code: "invalid_type"}}},
		{"NaN", map[string]any{"count": 1, "ratio": math.NaN()}, []validate.Issue{{Path: "/ratio", Code: "invalid_type"}}},
		{"infinity", map[string]any{"count": 1, "ratio": math.Inf(1)}, []validate.Issue{{Path: "/ratio", Code: "invalid_type"}}},
		{"missing", map[string]any{"count": 1}, []validate.Issue{{Path: "/ratio", Code: "required"}}},
	} {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()

			got, err := validate.ParseValue[Amounts](v, tt.doc)
			if tt.want == nil {
				if err != nil || got.Count != 1<<62 || got.Ratio != 0.5 {
					t.Fatalf("got %+v, %v; want both numbers as sent", got, err)
				}

				return
			}
			verr, ok := errors.AsType[*validate.Error](err)
			if !ok || !slices.Equal(verr.Issues, tt.want) {
				t.Errorf("got %v, want %+v", err, tt.want)
			}
		})
	}
}
