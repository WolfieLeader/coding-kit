package a

// Order is declared here and marshaled with encoding/json/v2 in another file.
type Order struct {
	Total int `json:"total,omitempty"` // want "in encoding/json/v2, omitempty does not omit zero numeric values; use omitzero"
}
