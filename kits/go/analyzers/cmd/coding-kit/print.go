package main

import (
	"bytes"
	"encoding/json" //nolint:depguard // x/tools prints with the first version, and this prints the same.
	"fmt"
	"io"
	"maps"
	"slices"

	"golang.org/x/tools/go/analysis"
)

// report is a diagnostic in the JSON that each checker of x/tools prints.
type report struct {
	Posn    string `json:"posn"`
	End     string `json:"end"`
	Message string `json:"message"`
	Related []struct {
		Posn    string `json:"posn"`
		Message string `json:"message"`
	} `json:"related"`
}

func printJSON(out io.Writer, roots []*pkg) error {
	tree := map[string]map[string]json.RawMessage{}

	for _, p := range roots {
		if len(p.result.Reports) > 0 {
			tree[p.ImportPath] = p.result.Reports
		}
	}

	data, err := json.MarshalIndent(tree, "", "\t")
	if err != nil {
		return err
	}

	_, err = fmt.Fprintf(out, "%s\n", data)

	return err
}

// printText prints each report once: a file is in its package, and again in the one with its tests. It returns
// the exit code, which is 3 for any report.
func (u *units) printText(out *bytes.Buffer, all []*analysis.Analyzer, roots []*pkg) (int, error) {
	code := 0

	for _, a := range all {
		seen := map[[3]string]bool{}

		for _, p := range u.ordered(roots, len(a.FactTypes) > 0) {
			if p.result.Reports[a.Name] == nil {
				continue
			}

			var reports []report
			if err := json.Unmarshal(p.result.Reports[a.Name], &reports); err != nil {
				return 0, err
			}

			for _, r := range reports {
				code = 3

				if key := [3]string{r.Posn, r.End, r.Message}; seen[key] {
					continue
				} else {
					seen[key] = true
				}

				fmt.Fprintf(out, "%s: %s\n", r.Posn, r.Message)

				for _, related := range r.Related {
					fmt.Fprintf(out, "%s: \t%s\n", related.Posn, related.Message)
				}
			}
		}
	}

	return code, nil
}

// ordered returns the roots in the order in which x/tools prints an analyzer: one with facts goes through the
// imports of a package before the package.
func (u *units) ordered(roots []*pkg, hasFacts bool) []*pkg {
	if !hasFacts {
		return roots
	}

	var (
		found []*pkg
		visit func(p *pkg)
	)

	seen := map[*pkg]bool{}
	visit = func(p *pkg) {
		if seen[p] {
			return
		}

		seen[p] = true

		imports := p.imports()
		for _, from := range slices.Sorted(maps.Keys(imports)) {
			visit(u.pkgs[imports[from]])
		}

		if !p.DepOnly {
			found = append(found, p)
		}
	}

	for _, p := range roots {
		visit(p)
	}

	return found
}
