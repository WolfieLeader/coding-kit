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

// Event has times, which v2 writes on its own, but not with an option.
type Event struct {
	BadDay   time.Time  `json:"bad_day,format:DateOnly"`              // want `^Go 1.27 refuses a struct with a format: tag option, so BadDay fails at run time\. Remove the option, and a time.Time is written as RFC 3339\. For another form, use a named type with MarshalText and UnmarshalText, or json.WithMarshalers and json.WithUnmarshalers$`
	BadPtr   *time.Time `json:"bad_ptr,omitzero,format:'2006-01-02'"` // want `so BadPtr fails`
	Good     time.Time  `json:"good"`
	GoodZero *time.Time `json:"good_zero,omitzero"`
	Untagged time.Time
	Ignored  time.Time `json:"-"`
}
