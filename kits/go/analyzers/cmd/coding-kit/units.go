package main

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json" //nolint:depguard // `go list` and x/tools write and read the first version.
	"errors"
	"fmt"
	"io"
	"maps"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"slices"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"golang.org/x/tools/go/analysis"
	"golang.org/x/tools/go/analysis/unitchecker"

	"github.com/WolfieLeader/coding-kit/kits/go/analyzers"
)

// keep is how long a result that no run asks for stays, as in Go's own cache.
const keep = 5 * 24 * time.Hour

var errNeedsSource = errors.New("only the checker of x/tools can answer this")

// pkg is a package as `go list` describes it, with what the analyzers said of it.
type pkg struct {
	ImportPath string // "app", and "app [app.test]" with its tests
	Dir        string
	Module     *analysis.Module
	DepOnly    bool
	Imports    []string
	ImportMap  map[string]string // the imports whose path in the code is another one

	GoFiles, CompiledGoFiles, IgnoredGoFiles, IgnoredOtherFiles                          []string
	CFiles, CXXFiles, MFiles, HFiles, FFiles, SFiles, SwigFiles, SwigCXXFiles, SysoFiles []string

	Error      *struct{}
	DepsErrors []*struct{}

	once   sync.Once
	result result
	err    error
}

// result is what the cache holds of one package.
type result struct {
	Facts   string                     `json:"facts"`   // the file with its types and facts, named after the sum of its content
	Reports map[string]json.RawMessage `json:"reports"` // by analyzer
}

// units runs the analyzers on one package at a time, each in a process of its own, as `go vet` does, and keeps
// what they said. The checker of x/tools reads every dependency from source again on each run, and holds them
// all in memory to the end: 110 CPU seconds and 12 GB on a repository of 4,900 files.
//
// A package is read again when anything that its process gets has changed. All of that is in the key: this
// program, the flags, the environment, the unit's whole config, and the content of every file that it names,
// which are the package's own and the types and facts of each import.
type units struct {
	cache string
	self  string
	flags []string
	env   []string
	base  string // the sum of the program, the flags and the environment
	pkgs  map[string]*pkg
	slots chan struct{}
	isNew atomic.Bool // something was analyzed, so the cache grew
}

// runUnits prints what the checker of x/tools would. It returns false, before it prints anything, for what it
// leaves to that checker: its other flags, and code that doesn't compile.
func runUnits(args []string, all []*analysis.Analyzer) (code int, ok bool) {
	flags, patterns, isJSON, ok := split(args, all)
	if !ok || hasDriver() {
		return 0, false
	}

	ctx, cancel := context.WithCancel(context.Background()) //nolint:forbidigo // main has no caller
	defer cancel()

	u, roots, err := load(ctx, flags, patterns)
	if err != nil || u.runAll(ctx, cancel) != nil {
		return 0, false
	}

	if u.isNew.Load() {
		u.trim()
	}

	if isJSON {
		return 0, printJSON(os.Stdout, roots) == nil
	}

	var out bytes.Buffer

	code, err = u.printText(&out, all, roots)
	if err != nil {
		return 0, false
	}

	_, _ = out.WriteTo(os.Stderr)

	return code, true
}

// split parts the flags of the analyzers from the packages.
func split(args []string, all []*analysis.Analyzer) (flags, patterns []string, isJSON, ok bool) {
	for i, arg := range args {
		name, isFlag := strings.CutPrefix(arg, "-")
		if !isFlag {
			patterns = args[i:]

			break
		}

		name = strings.TrimPrefix(name, "-")
		if name == "json" {
			isJSON = true

			continue
		}

		name, _, _ = strings.Cut(name, "=")
		name, _, _ = strings.Cut(name, ".")

		if !slices.ContainsFunc(all, func(a *analysis.Analyzer) bool { return a.Name == name }) {
			return nil, nil, false, false
		}

		flags = append(flags, arg)
	}

	isPackage := func(arg string) bool {
		return !strings.HasPrefix(arg, "-") && !strings.Contains(arg, "=") && !slices.Contains([]string{".go", ".cfg"}, filepath.Ext(arg))
	}

	ok = len(patterns) > 0 && patterns[0] != "help" && !slices.ContainsFunc(patterns, func(arg string) bool { return !isPackage(arg) })

	return flags, patterns, isJSON, ok
}

// load lists the packages and all that they import, as go/packages does, and returns the named ones in its order.
func load(ctx context.Context, flags, patterns []string) (*units, []*pkg, error) {
	out, err := exec.CommandContext(ctx, "go", "env", "GOARCH", "GOCACHE").Output()
	if err != nil {
		return nil, nil, err
	}

	goarch, goCache, _ := strings.Cut(strings.TrimSpace(string(out)), "\n")
	if !filepath.IsAbs(goCache) { // GOCACHE=off
		return nil, nil, errNeedsSource
	}

	self, err := os.Executable()
	if err != nil {
		return nil, nil, err
	}

	u := &units{
		// Beside Go's own results, so what keeps those between the runs of a CI keeps these.
		cache: filepath.Join(goCache, "coding-kit"),
		self:  self,
		flags: append([]string{"-json"}, flags...),
		// A unit is short, and others run beside it: threads and collecting garbage cost more than they save.
		env:   []string{"GOGC=400", "GOMAXPROCS=2", "GOARCH=" + goarch, analyzers.RoleEnv + "=" + os.Getenv(analyzers.RoleEnv)},
		pkgs:  map[string]*pkg{},
		slots: make(chan struct{}, runtime.GOMAXPROCS(0)),
	}

	program, err := sumFile(self)
	if err != nil {
		return nil, nil, err
	}

	u.base = fmt.Sprintf("%s %q %q", program, u.flags, u.env)

	if err := os.MkdirAll(u.cache, 0o750); err != nil {
		return nil, nil, err
	}

	fields := "ImportPath,Dir,Module,DepOnly,Imports,ImportMap,Error,DepsErrors,CompiledGoFiles,IgnoredGoFiles,IgnoredOtherFiles," +
		"CFiles,CXXFiles,MFiles,HFiles,FFiles,SFiles,SwigFiles,SwigCXXFiles,SysoFiles"
	list := append([]string{"list", "-e", "-deps", "-test", "-compiled", "-buildvcs=false", "-pgo=off", "-json=" + fields, "--"}, patterns...)

	out, err = exec.CommandContext(ctx, "go", list...).Output() //nolint:gosec // it lists the packages that the user names
	if err != nil {
		return nil, nil, err
	}

	var roots []*pkg

	for dec := json.NewDecoder(bytes.NewReader(out)); ; {
		p := &pkg{}
		if err := dec.Decode(p); errors.Is(err, io.EOF) { //nolint:musttag // `go list` names the fields as Go does
			break
		} else if err != nil {
			return nil, nil, err
		}

		if p.Error != nil || len(p.DepsErrors) > 0 || u.pkgs[p.ImportPath] != nil {
			return nil, nil, errNeedsSource
		}

		u.pkgs[p.ImportPath] = p
		if !p.DepOnly {
			roots = append(roots, p)
		}
	}

	if len(roots) == 0 {
		return nil, nil, errNeedsSource // it says that no package matches, and fails
	}

	return u, roots, nil
}

// hasDriver reports another program that lists the packages, such as Bazel's. x/tools looks for it in the same two places.
func hasDriver() bool {
	driver := os.Getenv("GOPACKAGESDRIVER")
	if driver == "" {
		driver, _ = exec.LookPath("gopackagesdriver")
	}

	return driver != "" && driver != "off"
}

func (u *units) runAll(ctx context.Context, cancel context.CancelFunc) error {
	var (
		wg     sync.WaitGroup
		failed sync.Once
		first  error
	)

	for _, p := range u.pkgs {
		wg.Go(func() {
			if _, err := u.run(ctx, p); err != nil {
				failed.Do(func() {
					first = err
					cancel()
				})
			}
		})
	}

	wg.Wait()

	return first
}

func (u *units) run(ctx context.Context, p *pkg) (result, error) {
	p.once.Do(func() { p.result, p.err = u.find(ctx, p) })

	return p.result, p.err
}

// find returns the result of a package from the cache, or else from the analyzers.
func (u *units) find(ctx context.Context, p *pkg) (result, error) {
	if p.ImportPath == "unsafe" {
		return result{}, nil
	}

	if len(p.CompiledGoFiles) == 0 {
		if len(p.GoFiles) > 0 {
			return result{}, errNeedsSource
		}

		return result{}, nil
	}

	cfg, err := u.config(ctx, p)
	if err != nil {
		return result{}, err
	}

	u.slots <- struct{}{}
	defer func() { <-u.slots }()

	key, err := u.key(cfg)
	if err != nil {
		return result{}, err
	}

	entry := filepath.Join(u.cache, key+".json")
	if r, err := u.read(entry); err == nil {
		return r, nil
	}

	u.isNew.Store(true)

	before := saved(cfg)

	r, err := u.analyze(ctx, cfg)
	if err != nil {
		return result{}, err
	}

	// A file that someone saved in the meantime may have been read before or after that, and may be back as it was.
	if again, err := u.key(cfg); err != nil || again != key || !slices.EqualFunc(saved(cfg), before, time.Time.Equal) {
		return result{}, errNeedsSource
	}

	data, err := json.Marshal(r)
	if err != nil {
		return result{}, err
	}

	return r, write(entry, data)
}

// config describes the unit of a package, as `go vet` does.
func (u *units) config(ctx context.Context, p *pkg) (*unitchecker.Config, error) {
	cfg := &unitchecker.Config{
		ID:           p.ImportPath,
		ImportPath:   path(p.ImportPath),
		GoFiles:      within(p.Dir, p.CompiledGoFiles),
		NonGoFiles:   within(p.Dir, p.CFiles, p.CXXFiles, p.MFiles, p.HFiles, p.FFiles, p.SFiles, p.SwigFiles, p.SwigCXXFiles, p.SysoFiles),
		IgnoredFiles: within(p.Dir, p.IgnoredGoFiles, p.IgnoredOtherFiles),
		Module:       p.Module,
		ImportMap:    map[string]string{},
		PackageVetx:  map[string]string{},
		VetxOnly:     p.DepOnly,
	}
	// cgo's files go by the name that Go's cache gives them, which has no ending. Assembly is no Go.
	cfg.GoFiles = slices.DeleteFunc(cfg.GoFiles, func(name string) bool { return !slices.Contains([]string{"", ".go"}, filepath.Ext(name)) })

	if p.Module != nil && p.Module.GoVersion != "" {
		cfg.GoVersion = "go" + p.Module.GoVersion
	}

	for from, id := range p.imports() {
		cfg.ImportMap[from] = path(id)

		if id == "unsafe" {
			continue
		}

		imported := u.pkgs[id]
		if imported == nil {
			return nil, errNeedsSource
		}

		r, err := u.run(ctx, imported)
		if err != nil {
			return nil, err
		}

		cfg.PackageVetx[path(id)] = filepath.Join(u.cache, r.Facts)
	}

	return cfg, nil
}

// key is the sum of all that the process of a unit gets.
func (u *units) key(cfg *unitchecker.Config) (string, error) {
	config, err := json.Marshal(cfg)
	if err != nil {
		return "", err
	}

	sum := sha256.New()
	sum.Write(fmt.Appendf(nil, "%s\n%s\n", u.base, config))

	// The name of a file with types and facts is its sum, so the config holds that one already.
	for _, name := range sources(cfg) {
		file, err := sumFile(name)
		if err != nil {
			return "", err
		}

		sum.Write([]byte(file))
	}

	return hex.EncodeToString(sum.Sum(nil)), nil
}

// sources names all that a unit reads but the facts of its imports.
func sources(cfg *unitchecker.Config) []string {
	return slices.Concat(cfg.GoFiles, cfg.NonGoFiles, cfg.IgnoredFiles)
}

// saved returns when each of a unit's files was last written.
func saved(cfg *unitchecker.Config) []time.Time {
	var times []time.Time

	for _, name := range sources(cfg) {
		info, err := os.Stat(name)
		if err != nil {
			return nil // key fails on it too
		}

		times = append(times, info.ModTime())
	}

	return times
}

func (u *units) read(entry string) (result, error) {
	var r result

	data, err := os.ReadFile(entry) //nolint:gosec // it is in the cache
	if err != nil {
		return r, err
	}

	if err := json.Unmarshal(data, &r); err != nil {
		return r, err
	}

	if r.Facts == "" {
		return r, errNeedsSource // each result has a file with facts, so this is none
	}

	return r, errors.Join(use(entry), use(filepath.Join(u.cache, r.Facts)))
}

// analyze starts this program on one unit, which the multichecker takes as a file that ends in .cfg.
func (u *units) analyze(ctx context.Context, cfg *unitchecker.Config) (result, error) {
	dir, err := os.MkdirTemp("", "coding-kit-")
	if err != nil {
		return result{}, err
	}
	defer os.RemoveAll(dir) //nolint:errcheck // the system clears its temporary folder

	unit := *cfg
	unit.Stdout, unit.VetxOutput = filepath.Join(dir, "reports"), filepath.Join(dir, "facts")

	config, err := json.Marshal(&unit)
	if err != nil {
		return result{}, err
	}

	name := filepath.Join(dir, "unit.cfg")
	if err := os.WriteFile(name, config, 0o600); err != nil { //nolint:gosec // it is in a new folder of ours
		return result{}, err
	}

	cmd := exec.CommandContext(ctx, u.self, append(slices.Clone(u.flags), name)...) //nolint:gosec // it is this program
	cmd.Env = u.env

	if err := cmd.Run(); err != nil {
		// A file with facts that isn't what its name says goes, so the next run writes it again.
		for _, name := range cfg.PackageVetx {
			if sum, sumErr := sumFile(name); sumErr == nil && filepath.Base(name) != sum+".facts" {
				_ = os.Remove(name)
			}
		}

		return result{}, err
	}

	facts, err := os.ReadFile(unit.VetxOutput)
	if err != nil {
		return result{}, err
	}

	r := result{Facts: fmt.Sprintf("%x.facts", sha256.Sum256(facts))}
	if err := write(filepath.Join(u.cache, r.Facts), facts); err != nil {
		return result{}, err
	}

	if cfg.VetxOnly {
		return r, nil
	}

	reports, err := os.ReadFile(unit.Stdout)
	if err != nil {
		return result{}, err
	}

	var tree map[string]map[string]json.RawMessage
	if err := json.Unmarshal(reports, &tree); err != nil {
		return result{}, err
	}

	r.Reports = tree[cfg.ID]
	for report := range maps.Values(r.Reports) {
		if !bytes.HasPrefix(report, []byte("[")) { // an analyzer that failed
			return result{}, errNeedsSource
		}
	}

	return r, nil
}

// imports yields each path that the code imports, with the package that it stands for.
func (p *pkg) imports() map[string]string {
	all := maps.Clone(p.ImportMap)
	if all == nil {
		all = map[string]string{}
	}

	mapped := slices.Collect(maps.Values(p.ImportMap))
	for _, id := range p.Imports {
		if id != "C" && !slices.Contains(mapped, id) {
			all[id] = id
		}
	}

	return all
}

// path takes the test that a package is built for out of its name.
func path(id string) string {
	name, _, _ := strings.Cut(id, " ")

	return name
}

func within(dir string, lists ...[]string) []string {
	var all []string

	for _, name := range slices.Concat(lists...) {
		if !filepath.IsAbs(name) {
			name = filepath.Join(dir, name)
		}

		all = append(all, name)
	}

	return all
}

func sumFile(name string) (string, error) {
	data, err := os.ReadFile(name)
	if err != nil {
		return "", err
	}

	return fmt.Sprintf("%x", sha256.Sum256(data)), nil
}

// write puts a file in place whole, since another run may read it.
func write(name string, data []byte) error {
	f, err := os.CreateTemp(filepath.Dir(name), "new-")
	if err != nil {
		return err
	}

	_, err = f.Write(data)
	if err := errors.Join(err, f.Close()); err != nil {
		return err
	}

	return os.Rename(f.Name(), name) //nolint:gosec // both are in the cache
}

// use marks a file of the cache as used today, and fails when it is gone.
func use(name string) error {
	info, err := os.Stat(name) //nolint:gosec // it is in the cache
	if err != nil || time.Since(info.ModTime()) < 24*time.Hour {
		return err
	}

	return os.Chtimes(name, time.Time{}, time.Now())
}

// trim deletes what no run used for a while.
func (u *units) trim() {
	files, _ := os.ReadDir(u.cache)
	for _, f := range files {
		if info, err := f.Info(); err == nil && time.Since(info.ModTime()) > keep {
			_ = os.Remove(filepath.Join(u.cache, f.Name())) //nolint:gosec // it is in the cache
		}
	}
}
