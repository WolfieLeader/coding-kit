package a

import "time"

type Config struct {
	BadTimeout time.Duration  `json:"bad_timeout"`                     // want `^encoding/json/v2 has no default representation for a time.Duration, and Go 1.27 refuses a format: tag option too, so BadTimeout fails at run time\. Use a named type with MarshalText and UnmarshalText, a number that names its unit \(TimeoutMS int64\), or json.WithMarshalers and json.WithUnmarshalers$`
	BadPtr     *time.Duration `json:"bad_ptr,omitzero"`                // want `no default representation for a time.Duration.* so BadPtr fails`
	BadNano    time.Duration  `json:"bad_nano,format:nano"`            // want `^Go 1.27 refuses a struct with a format: tag option, so BadNano fails at run time\. Remove the option\. Use a named type with MarshalText and UnmarshalText, a number that names its unit \(TimeoutMS int64\), or json.WithMarshalers and json.WithUnmarshalers$`
	BadISO     time.Duration  `json:"bad_iso,format:iso8601"`          // want `refuses a struct with a format: tag option, so BadISO fails`
	BadUnits   *time.Duration `json:"bad_units,omitzero,format:units"` // want `refuses a struct with a format: tag option, so BadUnits fails`
	GoodText   Text           `json:"good_text"`
	GoodMS     int64          `json:"good_ms"`
	Ignored    time.Duration  `json:"-"`
	NoJSONTag  time.Duration  `yaml:"no_json_tag"`
	unexported time.Duration  `json:"unexported"`
}
