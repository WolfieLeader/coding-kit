package use

import (
	"encoding/json/v2"

	"dep"
)

func encode(s dep.Settings) ([]byte, error) {
	return json.Marshal(s) // want `no default representation.* so Settings.Timeout fails` `so Settings.Grace fails` `refuses a struct with a format: tag option, so Settings.Nano fails` `so Inner.Retry fails`
}

// Each field is reported once, at the first call that reaches it. Custom writes its own JSON, but does not read it.
func decode(b []byte) ([]dep.Settings, error) {
	var s []dep.Settings
	err := json.Unmarshal(b, &s) // want `so Custom.Wait fails`

	return s, err
}

func encodeLists(l dep.Lists) ([]byte, error) {
	return json.Marshal(l) // want `so Item.Every fails` `so Kept.Until fails` `so Base.Since fails` `so struct.Limit fails`
}

// Hides replaces a field of another package in JSON, and v2 still refuses it for the option.
type Hides struct {
	dep.Old

	Every int64 `json:"every"`
}

func encodeHides(h Hides) ([]byte, error) {
	return json.Marshal(h) // want `refuses a struct with a format: tag option, so Old.Every fails`
}

func encodeStamped(s dep.Stamped) ([]byte, error) {
	return json.Marshal(s) // want `refuses a struct with a format: tag option, so Stamped.Day fails at run time\. Remove the option, and a time.Time`
}
