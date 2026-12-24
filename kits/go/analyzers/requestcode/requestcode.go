// Package requestcode reports a part of a request that the server runs or
// loads: the text of a template, the name of a plugin, and bytes that are read
// with encoding/gob, whose documentation says that it isn't hardened against
// adversarial inputs.
//
// It follows a value through the variables of one function. A name that the
// function holds against a list, a map or a check of its own first passes, when
// the other answer leaves. gosec reports some of
// the same (G708, G709), and misses html/template and a body behind a limit.
package requestcode

import (
	"golang.org/x/tools/go/analysis"

	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/internal/httpreq"
)

// messages holds what each function does with its first argument.
var messages = map[string]string{
	"(*text/template.Template).Parse": "whoever writes the template calls the methods of your data and can make it run without end: " +
		"write the template yourself, and put what the request says into its data",
	"(*html/template.Template).Parse": "whoever writes the template calls the methods of your data and writes the page's scripts: " +
		"write the template yourself, and put what the request says into its data",
	"plugin.Open": "the request picks the code that is loaded: look the name up in a map of your plugins",
	"encoding/gob.NewDecoder": "encoding/gob isn't made for bytes that a stranger wrote, and a small body can take much memory: " +
		"take JSON, and check it",
}

// Analyzer reports a part of a request that is run or loaded.
var Analyzer = &analysis.Analyzer{
	Name: "requestcode",
	Doc:  "report a part of a request that becomes a template, names a plugin or is read with encoding/gob",
	Run:  run,
}

func run(pass *analysis.Pass) (any, error) {
	httpreq.Decls(pass, func(s *httpreq.Scope) {
		for call, fn := range s.Calls {
			message, ok := messages[fn.FullName()]
			if !ok || len(call.Args) == 0 {
				continue
			}

			if given := call.Args[0]; s.Read(given) != nil && !s.IsChecked(given) {
				pass.Reportf(given.Pos(), "%s", message)
			}
		}
	})

	return nil, nil
}
