// Package kit loads the Go kit's decisions and picks, and renders its
// golangci-lint profiles, its reference pages and its generated fixtures.
package kit

import (
	"bytes"
	"embed"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"maps"
	"regexp"
	"slices"
	"strings"

	"go.yaml.in/yaml/v4"
)

const (
	layerBase = "base"
	stateOn   = "on"
	stateOff  = "off"

	dir       = "kits/go"
	atlasPath = "atlases/go-lint/linters.md"
)

// embedded holds the kit's own source files, so a command built from this
// package carries the kit it was built with.
//
//go:embed checks.yaml decisions.yaml picks.yaml settings.yaml
var embedded embed.FS

// Roles returns the profiles the kit renders, one golangci-lint
// configuration each.
func Roles() []string { return []string{"service", "library", "cli"} }

// Decision is the kit's ruling on one golangci-lint linter.
type Decision struct {
	Name   string   `yaml:"name"`
	State  string   `yaml:"state"`
	Why    string   `yaml:"why"`
	Layers []string `yaml:"layers"`
}

// Pick is one choice of the kit's stack: what to use for a job, and the
// imports or the calls it replaces. A pick bans imports or one call pattern,
// never both.
type Pick struct {
	ID  string `yaml:"id"`
	Job string `yaml:"job"`
	Use string `yaml:"use"`
	Why string `yaml:"why"`

	// Imports are the banned import paths. A path bans the package and
	// everything under it; a path that ends with $ bans that package only.
	Imports []string `yaml:"imports"`
	// Covers are import paths under a banned path that a fixture proves banned.
	Covers []string `yaml:"covers"`
	// Keep are import paths that a fixture proves still allowed: the pick
	// itself, and paths that only look like a banned one.
	Keep []string `yaml:"keep"`

	// Call is a pattern over the name of what is called or read, written
	// with the package's name: ^fmt\.Println$, or ^time\.Time\.Local$ for a
	// method.
	Call string `yaml:"call"`
	// Package is the import path of the package the call names. forbidigo
	// matches a call by package name, so without it a ban on http.DefaultClient
	// would report every package named http. A builtin has no package.
	Package string `yaml:"package"`
	// AllowIn is a path pattern where the call ban does not apply.
	AllowIn string `yaml:"allow-in"`
	// OnlyIn is a path pattern outside which the call ban does not apply.
	OnlyIn string `yaml:"only-in"`
	// Layers limit a call ban to some profiles. An import ban is in every profile.
	Layers []string `yaml:"layers"`

	// InsteadOf makes the pick a choice: it names the pick it replaces in a
	// project that chooses it. A stack holds a pick or its replacement, never
	// both.
	InsteadOf string `yaml:"instead-of"`

	// Seen names surveyed projects that ban the same thing.
	Seen []string `yaml:"seen"`
}

// Message is the text the linter prints when the pick is broken.
func (p *Pick) Message() string { return "use " + p.Use + ". " + p.Why }

// Kit is everything the kit decides.
type Kit struct {
	Settings map[string]any
	// Checks are the checks inside a linter that has its own, by linter.
	Checks map[string][]Group
	// Version is the pinned golangci-lint, for example v2.16.0.
	Version string
	// Go is the Go release a go.mod must name, for example 1.27.
	Go         string
	Decisions  []Decision
	Picks      []Pick
	Formatters []string
	Exclusions []map[string]any
}

type decisionsFile struct {
	Version string     `yaml:"golangci-lint"`
	Go      string     `yaml:"go"`
	Linters []Decision `yaml:"linters"`
}

type picksFile struct {
	Picks []Pick `yaml:"picks"`
}

type settingsFile struct {
	Settings   map[string]any   `yaml:"settings"`
	Formatters []string         `yaml:"formatters"`
	Exclusions []map[string]any `yaml:"exclusions"`
}

// Built returns the kit this package was built with.
func Built() (*Kit, error) { return loadFrom(embedded) }

// Load reads the kit from a file system rooted at the repository and checks
// that every decision and pick is complete.
func Load(repo fs.FS) (*Kit, error) {
	folder, err := fs.Sub(repo, dir)
	if err != nil {
		return nil, fmt.Errorf("open %s: %w", dir, err)
	}

	return loadFrom(folder)
}

func loadFrom(folder fs.FS) (*Kit, error) {
	var (
		decisions decisionsFile
		picks     picksFile
		settings  settingsFile
		checks    struct {
			Checks map[string][]Group `yaml:"checks"`
		}
	)

	for name, into := range map[string]any{
		"checks.yaml":    &checks,
		"decisions.yaml": &decisions,
		"picks.yaml":     &picks,
		"settings.yaml":  &settings,
	} {
		if err := decode(folder, name, into); err != nil {
			return nil, err
		}
	}

	k := &Kit{
		Version:    decisions.Version,
		Go:         decisions.Go,
		Decisions:  decisions.Linters,
		Picks:      picks.Picks,
		Formatters: settings.Formatters,
		Settings:   settings.Settings,
		Checks:     checks.Checks,
		Exclusions: settings.Exclusions,
	}

	if err := k.check(); err != nil {
		return nil, err
	}

	return k, nil
}

func decode(folder fs.FS, name string, into any) error {
	data, err := fs.ReadFile(folder, name)
	if err != nil {
		return fmt.Errorf("read %s: %w", name, err)
	}

	return decodeOne(data, name, into)
}

// decodeOne reads the one YAML document of a file. A field the kit does not
// know is refused, and so is a second document: only the first would be
// read, and whoever reviews the file reads all of it.
func decodeOne(data []byte, name string, into any) error {
	dec := yaml.NewDecoder(bytes.NewReader(data))
	dec.KnownFields(true)

	if err := dec.Decode(into); err != nil {
		return fmt.Errorf("parse %s: %w", name, err)
	}

	if err := dec.Decode(&struct{}{}); !errors.Is(err, io.EOF) {
		return fmt.Errorf("%s holds more than one YAML document", name)
	}

	return nil
}

func (k *Kit) check() error {
	var problems []error

	if k.Version == "" {
		problems = append(problems, errors.New("decisions.yaml: golangci-lint version is missing"))
	}

	if !goRelease.MatchString(k.Go) {
		problems = append(problems, fmt.Errorf("decisions.yaml: go is %q, want a release such as 1.27", k.Go))
	}

	names := make([]string, 0, len(k.Decisions))
	for i := range k.Decisions {
		d := &k.Decisions[i]
		names = append(names, d.Name)
		problems = append(problems, checkDecision(d)...)
		problems = append(problems, k.checkObserved("decisions.yaml: "+d.Name, d.Why))
	}

	for i := range k.Picks {
		problems = append(problems, k.checkObserved("picks.yaml: "+k.Picks[i].ID, k.Picks[i].Why))
	}

	for _, linter := range slices.Sorted(maps.Keys(k.Checks)) {
		for i, group := range k.Checks[linter] {
			problems = append(problems, k.checkObserved(fmt.Sprintf("checks.yaml: %s: group %d", linter, i+1), group.Why))
		}
	}

	if !slices.IsSorted(names) {
		problems = append(problems, errors.New("decisions.yaml: linters are not in alphabetical order"))
	}

	if len(slices.Compact(slices.Clone(names))) != len(names) {
		problems = append(problems, errors.New("decisions.yaml: a linter is decided twice"))
	}

	ids := map[string]bool{}

	for i := range k.Picks {
		p := &k.Picks[i]
		if ids[p.ID] {
			problems = append(problems, fmt.Errorf("picks.yaml: id %q is used twice", p.ID))
		}

		ids[p.ID] = true

		for _, problem := range checkPick(p) {
			problems = append(problems, fmt.Errorf("picks.yaml: %w", problem))
		}
	}

	problems = append(problems, k.checkChoices(), k.checkStacks(), k.checkMessages(), k.checkSettings(), k.checkChecks())

	return errors.Join(problems...)
}

// Choices returns the picks a project may take instead of a default one.
func (k *Kit) Choices() []Pick {
	var choices []Pick

	for i := range k.Picks {
		if k.Picks[i].InsteadOf != "" {
			choices = append(choices, k.Picks[i])
		}
	}

	return choices
}

// pick returns the pick with the id, or nil.
func (k *Kit) pick(id string) *Pick {
	for i := range k.Picks {
		if k.Picks[i].ID == id {
			return &k.Picks[i]
		}
	}

	return nil
}

// stackOf returns the picks in force when a project takes the named choices:
// each chosen pick stands in for the one it replaces. No choices give the
// kit's defaults.
func (k *Kit) stackOf(choose []string) []Pick {
	replaced := make([]string, 0, len(choose))

	for _, id := range choose {
		if p := k.pick(id); p != nil {
			replaced = append(replaced, p.InsteadOf)
		}
	}

	var picks []Pick

	for i := range k.Picks {
		p := &k.Picks[i]
		if taken := p.InsteadOf == "" || slices.Contains(choose, p.ID); taken && !slices.Contains(replaced, p.ID) {
			picks = append(picks, *p)
		}
	}

	return picks
}

// checkChoices checks that every choice replaces a default pick, and that
// the two exclude each other: each bans what the other keeps, so a project
// has one of them and never both.
func (k *Kit) checkChoices() error {
	var problems []error

	for _, c := range k.Choices() {
		fail := func(format string, args ...any) {
			problems = append(problems, fmt.Errorf("picks.yaml: "+c.ID+": "+format, args...))
		}

		replaced := k.pick(c.InsteadOf)

		switch {
		case replaced == nil:
			fail("instead-of names %q, which is no pick", c.InsteadOf)

			continue
		case replaced.InsteadOf != "":
			fail("instead-of names %s, which is a choice itself", replaced.ID)
		case replaced.Call != "" || c.Call != "":
			fail("a choice is between packages: it and %s ban imports", replaced.ID)
		}

		for _, kept := range replaced.Keep {
			if !c.bans(kept) {
				fail("%s is kept by %s and not banned here, so a project could have both", kept, replaced.ID)
			}
		}

		for _, kept := range c.Keep {
			if !replaced.bans(kept) {
				fail("%s is kept here and not banned by %s, so a project could have both", kept, replaced.ID)
			}
		}
	}

	return errors.Join(problems...)
}

// checkStacks checks the kit's defaults and each choice taken alone. A
// project's own combination of choices is checked when it is rendered.
func (k *Kit) checkStacks() error {
	seen := map[string]bool{}

	var problems []error

	for _, choose := range append([][]string{nil}, choicesAlone(k.Choices())...) {
		for _, problem := range checkStack(k.stackOf(choose)) {
			// The stacks share most picks, so they share most problems.
			if text := problem.Error(); !seen[text] {
				seen[text] = true

				problems = append(problems, fmt.Errorf("picks.yaml: %w", problem))
			}
		}
	}

	return errors.Join(problems...)
}

func choicesAlone(choices []Pick) [][]string {
	alone := make([][]string, 0, len(choices))
	for i := range choices {
		alone = append(alone, []string{choices[i].ID})
	}

	return alone
}

// checkStack checks the picks of one stack against each other: no path is
// banned twice, kept by one pick and banned by another, or banned under
// another banned path.
func checkStack(picks []Pick) []error {
	var (
		problems []error
		banned   = map[string]string{}
	)

	for i := range picks {
		p := &picks[i]

		for _, path := range p.Imports {
			// A path and the same path with $ are one rule for depguard: the later one would replace the message of the earlier.
			exact := strings.TrimSuffix(path, "$")

			if other, twice := banned[exact]; twice {
				problems = append(problems, fmt.Errorf("%s is banned by %s and by %s", path, other, p.ID))
			}

			banned[exact] = p.ID
		}
	}

	for i := range picks {
		for _, path := range picks[i].Keep {
			if id := bannedBy(picks, path); id != "" {
				problems = append(problems, fmt.Errorf("%s is kept by one pick and banned by %s", path, id))
			}
		}
	}

	return append(problems, checkNesting(picks)...)
}

// checkNesting checks that no banned path is under another banned path.
// depguard tests an import against one rule only, the nearest one before it
// in sorted order, so a rule for a/b/c would hide a/b from an import of a/b/d.
func checkNesting(picks []Pick) []error {
	var problems []error

	for i := range picks {
		for _, path := range picks[i].Imports {
			inner := strings.TrimSuffix(path, "$")

			for j := range picks {
				for _, outer := range picks[j].Imports {
					if !strings.HasSuffix(outer, "$") && strings.HasPrefix(inner, outer+"/") {
						problems = append(problems, fmt.Errorf("%s, which %s bans, is under %s, which %s already bans", path, picks[i].ID, outer, picks[j].ID))
					}
				}
			}
		}
	}

	return problems
}

// checkMessages checks that no pick's message is part of another's. An
// exclusion finds its pick's findings by the message, so a message inside
// another one would hide the other pick's findings too.
func (k *Kit) checkMessages() error {
	var problems []error

	for i := range k.Picks {
		for j := range k.Picks {
			if i != j && strings.Contains(k.Picks[j].Message(), k.Picks[i].Message()) {
				problems = append(problems, fmt.Errorf("picks.yaml: the message of %s is part of the message of %s", k.Picks[i].ID, k.Picks[j].ID))
			}
		}
	}

	return errors.Join(problems...)
}

// generatedSettings are the linters whose settings the kit renders itself.
func generatedSettings() []string { return []string{"depguard", "forbidigo", "gomoddirectives"} }

// checkSettings checks that settings.yaml configures and excludes only
// linters that are on, and none whose settings are generated.
func (k *Kit) checkSettings() error {
	var problems []error

	on := func(name string) bool {
		return slices.ContainsFunc(k.Decisions, func(d Decision) bool { return d.Name == name && d.State == stateOn })
	}

	for name := range k.Settings {
		switch {
		case slices.Contains(generatedSettings(), name):
			problems = append(problems, fmt.Errorf("settings.yaml: the settings of %s are generated", name))
		case !on(name):
			problems = append(problems, fmt.Errorf("settings.yaml: %s has settings and is not on", name))
		}
	}

	for _, rule := range k.Exclusions {
		linters, _ := rule["linters"].([]any)
		if len(linters) == 0 {
			problems = append(problems, errors.New("settings.yaml: an exclusion names no linters"))
		}

		for _, linter := range linters {
			if name, _ := linter.(string); !on(name) {
				problems = append(problems, fmt.Errorf("settings.yaml: an exclusion names %v, which is not on", linter))
			}
		}
	}

	return errors.Join(problems...)
}

// namedRelease is a golangci-lint release a reason names.
var namedRelease = regexp.MustCompile(`golangci-lint (v[0-9]+\.[0-9]+\.[0-9]+)`)

// checkObserved fails a reason that names a golangci-lint other than the
// pinned one: a reason is what the pinned release does, and an upgrade checks
// every reason again.
func (k *Kit) checkObserved(where, why string) error {
	for _, named := range namedRelease.FindAllStringSubmatch(why, -1) {
		if named[1] != k.Version {
			return fmt.Errorf("%s: why names golangci-lint %s, and the kit pins %s: check the reason on %s", where, named[1], k.Version, k.Version)
		}
	}

	return nil
}

func checkDecision(d *Decision) []error {
	var problems []error

	fail := func(format string, args ...any) {
		problems = append(problems, fmt.Errorf("decisions.yaml: "+d.Name+": "+format, args...))
	}

	switch d.State {
	case stateOn:
	case stateOff:
		if len(d.Layers) > 0 {
			fail("a linter that is off has no layers")
		}
	default:
		fail("state is %q, want on or off", d.State)
	}

	if !sentence(d.Why) {
		fail("why must be a sentence that ends with a period")
	}

	if err := checkLayers(d.Layers); err != nil {
		fail("%w", err)
	}

	return problems
}

func checkPick(p *Pick) []error {
	var problems []error

	fail := func(format string, args ...any) {
		problems = append(problems, fmt.Errorf(p.ID+": "+format, args...))
	}

	if (len(p.Imports) == 0) == (p.Call == "") {
		fail("set exactly one of imports and call")
	}

	if p.ID == "" || p.Job == "" || p.Use == "" {
		fail("id, job and use are required")
	}

	if strings.HasSuffix(p.Use, ".") {
		fail("use is a phrase with no period: the message adds one")
	}

	if !sentence(p.Why) {
		fail("why must be a sentence that ends with a period")
	}

	// forbidigo prints the message quoted, so a quote or a backslash in it
	// would be escaped and the pick's exclusion would not find it.
	if strings.ContainsAny(p.Use+p.Why, "\"\\") {
		fail("use and why take no double quote and no backslash")
	}

	for _, problem := range p.checkKind() {
		fail("%s", problem)
	}

	for _, pattern := range []string{p.Call, p.AllowIn, p.OnlyIn} {
		if _, err := regexp.Compile(pattern); err != nil {
			fail("%w", err)
		}
	}

	if err := errors.Join(p.checkPaths(), checkLayers(p.Layers)); err != nil {
		fail("%w", err)
	}

	return problems
}

// checkKind checks that the pick sets only the fields of its kind: an import
// ban or a call ban.
func (p *Pick) checkKind() []string {
	var problems []string

	if p.AllowIn != "" && p.OnlyIn != "" {
		problems = append(problems, "set allow-in or only-in, not both")
	}

	if p.Call == "" {
		if p.AllowIn != "" || p.OnlyIn != "" || len(p.Layers) > 0 || p.Package != "" {
			problems = append(problems, "allow-in, only-in, layers and package apply to a call ban only")
		}

		return problems
	}

	if len(p.Covers) > 0 || len(p.Keep) > 0 {
		problems = append(problems, "covers and keep apply to an import ban only")
	}

	// forbidigo matches the package's name in the pattern and its path in
	// pkg. A pattern that begins with another name, or with no name, would
	// never match.
	switch name := `^` + standInName(p.Package) + `\.`; {
	case p.Package == "" && strings.Contains(p.Call, "."):
		problems = append(problems, "the call names something in a package: set package to its import path")
	case p.Package != "" && !strings.HasPrefix(p.Call, name):
		problems = append(problems, "the call must begin with "+name+", the name of package "+p.Package)
	}

	return problems
}

// checkPaths checks that every path of the pick is an import path, and that
// every covered path is under a banned one.
func (p *Pick) checkPaths() error {
	var problems []error

	for _, path := range slices.Concat(p.Imports, p.Covers, p.Keep) {
		if !importPath.MatchString(path) {
			problems = append(problems, fmt.Errorf("%q is not an import path", path))
		}
	}

	for _, path := range slices.Concat(p.Covers, p.Keep) {
		if strings.HasSuffix(path, "$") {
			problems = append(problems, fmt.Errorf("%s: only a banned path ends with $", path))
		}
	}

	for _, path := range p.Covers {
		if !p.bans(path) || slices.Contains(p.Imports, path) {
			problems = append(problems, fmt.Errorf("covers: %s is not under a banned path", path))
		}
	}

	return errors.Join(problems...)
}

// goRelease matches a Go release without its patch number.
var goRelease = regexp.MustCompile(`^1\.[0-9]+$`)

// importPath matches an import path, with an optional $ that marks it exact.
var importPath = regexp.MustCompile(`^[A-Za-z0-9._~-]+(/[A-Za-z0-9._~-]+)*\$?$`)

// bans reports whether the pick bans the import path.
func (p *Pick) bans(path string) bool {
	for _, banned := range p.Imports {
		exact, only := strings.CutSuffix(banned, "$")
		if path == exact || (!only && strings.HasPrefix(path, exact+"/")) {
			return true
		}
	}

	return false
}

// bannedBy returns the id of the pick that bans the import path, or "".
func bannedBy(picks []Pick, path string) string {
	for i := range picks {
		if picks[i].bans(path) {
			return picks[i].ID
		}
	}

	return ""
}

func checkLayers(layers []string) error {
	for _, layer := range layers {
		if layer != layerBase && !slices.Contains(Roles(), layer) {
			return fmt.Errorf("unknown layer %q", layer)
		}
	}

	return nil
}

func sentence(s string) bool {
	return len(s) > 1 && strings.HasSuffix(s, ".") && s == strings.TrimSpace(s)
}

// applies reports whether a decision or pick with these layers is part of a
// role's profile. No layers means base, which is part of every profile.
func applies(layers []string, role string) bool {
	return len(layers) == 0 || slices.Contains(layers, layerBase) || slices.Contains(layers, role)
}

// Enabled returns the linters that run in a role's profile.
func (k *Kit) Enabled(role string) []Decision {
	var on []Decision

	for i := range k.Decisions {
		d := &k.Decisions[i]
		if d.State == stateOn && applies(d.Layers, role) {
			on = append(on, *d)
		}
	}

	return on
}

// PicksFor returns the picks that apply in a role's profile when a project
// takes the named choices. No choices give the kit's defaults.
func (k *Kit) PicksFor(role string, choose ...string) []Pick {
	var picks []Pick

	for _, p := range k.stackOf(choose) {
		if applies(p.Layers, role) {
			picks = append(picks, p)
		}
	}

	return picks
}
