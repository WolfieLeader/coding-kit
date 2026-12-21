// Written by hand: the functions and methods the fixtures call, with the
// arguments in the places the real package has them. The rest of the
// stand-in is generated.

package yaml

// Marshal stands in for the function of the real package.
func Marshal(in any) ([]byte, error) { return nil, nil }

// Unmarshal stands in for the function of the real package.
func Unmarshal(in []byte, out any) error { return nil }

// Dump stands in for the function of the real package.
func Dump(in any) ([]byte, error) { return nil, nil }

// Load stands in for the function of the real package.
func Load(in []byte, out any) error { return nil }

// Encoder stands in for the type of the real package.
type Encoder struct{}

// Encode stands in for the method of the real package.
func (e *Encoder) Encode(v any) error { return nil }

// Decoder stands in for the type of the real package.
type Decoder struct{}

// Decode stands in for the method of the real package.
func (dec *Decoder) Decode(v any) error { return nil }

// Dumper stands in for the type of the real package.
type Dumper struct{}

// Dump stands in for the method of the real package.
func (d *Dumper) Dump(in any) error { return nil }

// Loader stands in for the type of the real package.
type Loader struct{}

// Load stands in for the method of the real package.
func (l *Loader) Load(out any) error { return nil }
