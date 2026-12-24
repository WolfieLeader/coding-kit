package use

import (
	"encoding/json/v2"

	"dep"
)

func encode(s dep.Settings) ([]byte, error) {
	return json.Marshal(s) // want `fails at run time on Settings.Timeout` `fails at run time on Settings.Grace` `fails at run time on Inner.Retry`
}

// Each field is reported once, at the first call that reaches it. Custom writes its own JSON, but does not read it.
func decode(b []byte) ([]dep.Settings, error) {
	var s []dep.Settings
	err := json.Unmarshal(b, &s) // want `fails at run time on Custom.Wait`

	return s, err
}

func encodeLists(l dep.Lists) ([]byte, error) {
	return json.Marshal(l) // want `on Item.Every` `on Kept.Until` `on Base.Since` `on struct.Limit`
}
