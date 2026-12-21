package a

import "time"

type Config struct {
	BadTimeout time.Duration  `json:"bad_timeout"`      // want "time.Duration JSON field lacks explicit format option.*; encoding/json/v2 fails at run time without one"
	BadPtr     *time.Duration `json:"bad_ptr,omitzero"` // want "time.Duration JSON field lacks explicit format option.*; encoding/json/v2 fails at run time without one"
	GoodNano   time.Duration  `json:"good_nano,format:nano"`
	GoodISO    time.Duration  `json:"good_iso,format:iso8601"`
	GoodUnits  *time.Duration `json:"good_units,omitzero,format:units"`
	Ignored    time.Duration  `json:"-"`
	NoJSONTag  time.Duration  `yaml:"no_json_tag"`
	unexported time.Duration  `json:"unexported"`
}
