// Package httpreq knows a request of net/http, Gin, Echo, Fiber and chi, and
// follows what it brings through one function: a header, a field, the body.
package httpreq

import (
	"go/types"
	"regexp"
	"slices"

	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/internal/typeutil"
)

// Packages are those whose types bring what the caller sent.
var Packages = []string{"net/http", "net/url", "mime/multipart"}

// stored names a method that returns what the program itself put with the request.
var stored = regexp.MustCompile(`^(?:(?:Must)?Get(?:String)?|Value|Locals)$`)

// IsStored reports a method that returns what the program itself put with the
// request. Get does so in Gin and Echo, and reads a header in Fiber.
func IsStored(fn *types.Func) bool {
	return stored.MatchString(fn.Name()) && !(isOfFiber(fn) && fn.Name() == "Get")
}

// IsBuilder reports a strings.Builder or a bytes.Buffer.
func IsBuilder(t types.Type) bool {
	return typeutil.IsNamedOrPtr(t, "strings", "Builder") || typeutil.IsNamedOrPtr(t, "bytes", "Buffer")
}

// deepest is how far IsText looks into a type, which may hold itself: type Tree map[string]Tree.
const deepest = 8

// IsText reports a type that can hold a caller's text. A number, a time and an
// ID can't.
func IsText(t types.Type) bool { return holdsText(t, 0) }

func holdsText(t types.Type, depth int) bool {
	if t == nil || depth > deepest {
		return false
	}

	if IsBuilder(t) || IsReader(t) || typeutil.IsNamedOrPtr(t, "strings", "Replacer") {
		return true
	}

	holds := func(t types.Type) bool { return holdsText(t, depth+1) }

	switch u := t.Underlying().(type) {
	case *types.Basic:
		return u.Info()&types.IsString != 0
	case *types.Slice:
		b, ok := typeutil.Under[*types.Basic](u.Elem())

		return ok && (b.Kind() == types.Byte || b.Kind() == types.Rune) || holds(u.Elem())
	case *types.Array:
		return holds(u.Elem())
	case *types.Chan:
		return holds(u.Elem())
	case *types.Map:
		return holds(u.Elem()) || holds(u.Key())
	case *types.Pointer:
		return holds(u.Elem())
	case *types.Union:
		return slices.ContainsFunc(slices.Collect(u.Terms()), func(term *types.Term) bool { return holds(term.Type()) })
	case *types.Interface: // any, or what a type parameter may be
		return u.NumExplicitMethods() == 0 &&
			!slices.ContainsFunc(slices.Collect(u.EmbeddedTypes()), func(t types.Type) bool { return !holds(t) })
	case *types.Signature: // iter.Seq: a function that gets a function for each text
		if u.Params().Len() == 1 && u.Results().Len() == 0 {
			yield, ok := typeutil.Under[*types.Signature](u.Params().At(0).Type())

			return ok && holds(yield.Params())
		}
	case *types.Tuple:
		return slices.ContainsFunc(slices.Collect(u.Variables()), func(v *types.Var) bool { return holds(v.Type()) })
	}

	return false
}

// IsRequest reports a request, a part of one that isn't text itself, or what a
// router makes of it: a type with a field or a method Request. An http.Response
// has that field too, and is the answer of another server.
func IsRequest(t types.Type) bool {
	if t == nil || typeutil.IsNamedOrPtr(t, "net/http", "Response") {
		return false
	}

	for _, name := range []string{"Request", "URL", "Values", "Header", "Form", "FileHeader"} {
		for _, path := range Packages {
			if typeutil.IsNamedOrPtr(t, path, name) {
				return true
			}
		}
	}

	switch obj, _, _ := types.LookupFieldOrMethod(t, true, nil, "Request"); obj := obj.(type) {
	case *types.Var:
		return isHTTPRequest(obj.Type())
	case *types.Func:
		return obj.Signature().Results().Len() == 1 && isHTTPRequest(obj.Signature().Results().At(0).Type())
	}

	return false
}

func isHTTPRequest(t types.Type) bool {
	return typeutil.IsNamedOrPtr(t, "net/http", "Request") || typeutil.IsNamedOrPtr(t, "github.com/valyala/fasthttp", "Request")
}

var reads = regexp.MustCompile(`(?:Decoder|Reader|Scanner)$`)

// IsReader reports a type that hands on the text it reads.
func IsReader(t types.Type) bool {
	if t == nil {
		return false
	}

	obj, _, _ := types.LookupFieldOrMethod(t, true, nil, "Read")
	_, isMethod := obj.(*types.Func)

	return isMethod || reads.MatchString(typeutil.TypeName(t))
}
