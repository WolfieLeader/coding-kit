package validate

import (
	"fmt"
	"math"
	"reflect"
	"slices"
	"strconv"
	"strings"

	"github.com/go-playground/validator/v10"
)

// chunkBytes is how much one look of v at a piece of a document may write.
// maxChunk is what it may grow to when a rule such as min=2000 needs a longer
// piece, and maxWindow is what the neighbors that a piece is shown with may cost.
// maxWaste is what all looks together may write that isn't about their piece.
const (
	chunkBytes = 2 << 20
	maxChunk   = 2 * maxFailures
	maxWindow  = 8 << 20
	maxWaste   = 8 << 20
)

// liteBytes is the cost up to which a neighbor is shown as it is, and not cut short.
const liteBytes = 4 << 10

// levelBytes is what v allocates for each list that it goes through on the way to a piece, and
// neighborBytes for each neighbor of the piece.
const (
	levelBytes    = 200
	neighborBytes = 100
)

// divePanicMsg is the exact panic value validator emits when a dive rule runs
// on a non-collection (validator/v10/validator.go).
const divePanicMsg = "dive error! can't dive on a non slice or map"

// place is where a value of the document sits.
type place struct {
	path   string // as v names it, with the indexes that a piece gives it
	length int    // of its path in the whole document
	depth  int    // how many lists it is in
	rules  rules
	up     *place
	whole  reflect.Value // the value, with all of its items

	field  string        // the path of the struct field that holds it
	parent reflect.Value // the struct that has the field
	shown  reflect.Value // that struct as the last piece had it
	base   int           // the length of that struct's own path

	lost  bool   // no piece passes the rules here, though the whole value does
	asked string // the last rule that the whole value was asked about
	stop  bool   // the whole value fails its rules, so v goes no further
}

// member is the place of field i of object, which v is shown as piece.
func (p *place) member(object, piece reflect.Value, i int) *place {
	field := object.Type().Field(i)
	in := &place{
		path: field.Name, length: p.length + 1 + len(field.Name), depth: p.depth, rules: tagRules(field.Tag),
		up: p, whole: object.Field(i), parent: p.parent, shown: p.shown, base: p.base,
	}
	if p.path != "" {
		in.path = p.path + "." + field.Name
	}
	if object.CanInterface() { // not an unexported embedded struct
		in.parent, in.shown, in.base = object, piece, len(p.path)
	}
	in.field = in.path

	return in
}

func (p *place) item(whole reflect.Value, label string, length int, below rules) *place {
	return &place{
		path: p.path + "[" + label + "]", length: length, depth: p.depth + 1, rules: below, up: p, whole: whole,
		field: p.field, parent: p.parent, shown: p.shown, base: p.base,
	}
}

// inParent is the path as v names it when it's asked about the parent alone.
func (p *place) inParent() string {
	return strings.TrimPrefix(p.parent.Type().Name()+p.path[p.base:], ".")
}

// failure is a failure at a piece's own path or at one around it.
type failure struct {
	length int    // of the path
	rule   string // the rule that failed
	alias  string // that rule's name in the tag
	list   string // the rule with its parameter, as a tag has it, when it's a list that failed
}

func failureAt(length int, one validator.FieldError) failure {
	at := failure{length: length, rule: one.ActualTag(), alias: one.Tag()}
	switch one.Kind() { // and not the key of a map, which has the path of its item
	case reflect.Slice, reflect.Array, reflect.Map:
		at.list = at.rule
		if one.Param() != "" && !strings.Contains(at.rule, "|") { // the name of an OR has its parameters
			at.list += "=" + one.Param()
		}
	}

	return at
}

// outcome is what v said about a piece.
type outcome struct {
	size     int // of the failures at the piece's own items and fields
	around   int // how many failures are at the piece's own path, or at one around it
	failed   []failure
	stopped  bool // v doesn't get to the piece in the whole document either
	panicked bool // or v wasn't asked
}

// unseen reports whether v may have stopped before the piece's items: a rule
// on a list fails, and v doesn't dive into it. A piece is shorter than the
// list it's from, so the whole list may well pass.
func (o outcome) unseen() bool { return o.panicked || len(o.failed) > 0 }

// at returns the failures at the path of p.
func (o outcome) at(p *place) []failure {
	return slices.DeleteFunc(slices.Clone(o.failed), func(one failure) bool { return one.length != len(p.path) })
}

// runner puts a piece in the place of the value it's from, and has v check the document.
type runner func(piece reflect.Value) outcome

// chunker has v check a document in pieces, and adds up the failures until
// there are too many. Each piece sits in a copy of the root, so a rule still
// finds the rest of the document through Top and Parent.
type chunker struct {
	v     *validator.Validate
	limit int
	size  int
	waste int // what v wrote or allocated for more than the pieces it was asked about
	top   any // a pointer to the root when that's a struct
	// v.StructFiltered looks only at what is at target or around it, and at nothing in skip.
	target string
	skip   []string
}

// measure returns what v would write about root, or something over limit.
func measure(v *validator.Validate, root reflect.Value, limit int) int {
	c := &chunker{v: v, limit: limit}
	switch root.Kind() {
	case reflect.Struct:
		if root.Type().ConvertibleTo(timeType) {
			return 0
		}
		c.top = root.Addr().Interface()
		c.object(root, &place{path: root.Type().Name(), whole: root}, func(piece reflect.Value) outcome {
			return c.weigh(func() error { return v.StructFiltered(piece.Addr().Interface(), c.leaveOut) })
		})
	case reflect.Slice, reflect.Array, reflect.Map:
		if !hasValidatedStruct(root.Type(), map[reflect.Type]bool{}) {
			return 0
		}
		tag := diveTag(root.Type())
		c.visit(root, &place{whole: root, parent: root, rules: rules{text: tag, known: true}}, func(piece reflect.Value) outcome {
			return c.weigh(func() error { return v.Var(piece.Interface(), tag) })
		})
	default:
	}

	return c.size
}

// leaveOut is the validator.FilterFunc that keeps v to the piece it's asked about.
func (c *chunker) leaveOut(namespace []byte) bool {
	if !startsPath(namespace, c.target) {
		n := len(namespace) // what isn't below target has to be around it
		if len(c.target) < n || c.target[:n] != string(namespace) || !endsPath(c.target[n:]) {
			return true
		}
	}

	return slices.ContainsFunc(c.skip, func(path string) bool { return startsPath(namespace, path) })
}

// startsPath is within for the bytes that v holds. It runs for each field of a document, and doesn't copy.
func startsPath(path []byte, parent string) bool {
	return len(path) >= len(parent) && string(path[:len(parent)]) == parent &&
		(parent == "" || len(path) == len(parent) || path[len(parent)] == '.' || path[len(parent)] == '[')
}

// within reports whether path is at parent or below it.
func within(path, parent string) bool {
	rest, ok := strings.CutPrefix(path, parent)

	return ok && (parent == "" || endsPath(rest))
}

func endsPath(rest string) bool { return rest == "" || rest[0] == '.' || rest[0] == '[' }

// ask runs v on what is at a place, but for the paths in skip.
func (c *chunker) ask(at *place, skip []string, run func() outcome) outcome {
	c.size += at.depth * levelBytes
	if c.waste > maxWaste {
		return outcome{panicked: true}
	}
	for p := at.up; p != nil; p = p.up {
		if p.lost {
			return outcome{panicked: true}
		}
	}
	c.target, c.skip = at.path, skip

	return c.settle(run(), at, run)
}

func (c *chunker) weigh(check func() error) outcome {
	errs, panicked := failuresOf(check)
	out := outcome{panicked: panicked}
	for _, one := range errs {
		path := one.StructNamespace()
		switch {
		case path != c.target && within(path, c.target):
			out.size += sizeOf(one)
		case within(c.target, path):
			out.around++
			out.failed = append(out.failed, failureAt(len(path), one))
		default:
			c.waste += sizeOf(one)
		}
	}

	return out
}

// settle finds out what a failure around a piece means. The rule of a struct
// runs after the fields, and keeps v from nothing. A rule in a tag does, but
// only when the whole value fails it too.
func (c *chunker) settle(out outcome, at *place, run func() outcome) outcome {
	for p := at; p != nil && !out.panicked; p = p.up {
		if len(out.at(p)) == 0 {
			continue
		}
		byTag := c.byTag(out, p, run)
		out.failed = slices.DeleteFunc(out.failed, func(one failure) bool { return one.length == len(p.path) })
		out.failed = append(out.failed, byTag...)
		if len(byTag) == 0 {
			continue
		}
		if c.stops(p, byTag) {
			out.stopped = true

			return out
		}
		p.lost = p != at // a longer piece may pass at its own place
	}

	return out
}

// byTag returns the failures at a place that aren't from the rule of a struct.
func (c *chunker) byTag(out outcome, p *place, run func() outcome) []failure {
	failed := out.at(p)
	for _, one := range c.byStruct(p, run) {
		if i := slices.Index(failed, one); i >= 0 {
			failed = slices.Delete(failed, i, i+1)
		}
	}

	return failed
}

// byStruct returns the failures at a place that are there without the field too, from the rule of a struct.
func (c *chunker) byStruct(p *place, run func() outcome) []failure {
	if c.top != nil {
		skip := c.skip
		c.skip = append(slices.Clip(skip), p.field)
		out := run()
		c.skip = skip

		return out.at(p)
	}
	if !p.shown.IsValid() {
		return nil
	}

	return c.structFailures(p.shown, p.inParent())
}

// structFailures runs only the rules of a struct itself, and returns what they say about path.
func (c *chunker) structFailures(object reflect.Value, path string) (failed []failure) {
	errs, _ := failuresOf(func() error {
		return c.v.StructFiltered(object.Addr().Interface(), func([]byte) bool { return true })
	})
	for _, one := range errs {
		if one.StructNamespace() == path {
			failed = append(failed, failureAt(len(c.target), one))
		}
	}

	return failed
}

// stops reports whether the whole list at a place fails a rule that a piece of
// it failed. No other rule of the tag counts, since v may read another tag, or
// the rules of RegisterStructValidationMapRules. And a rule that reads more than
// the list can answer differently outside of the document.
func (c *chunker) stops(p *place, failed []failure) bool {
	before, _, _ := p.rules.cut()
	for _, one := range failed {
		if p.stop {
			break
		}
		if one.list == p.asked || !readsOnlyList(one.list) || !slices.Contains(strings.Split(before, ","), one.list) || !p.whole.CanInterface() {
			continue
		}
		p.asked = one.list
		errs, _ := failuresOf(func() error { return c.v.Var(p.whole.Interface(), one.list) })
		p.stop = len(errs) > 0
	}

	return p.stop
}

func readsOnlyList(rule string) bool {
	return !slices.ContainsFunc(strings.Split(rule, "|"), func(one string) bool {
		name, _, _ := strings.Cut(one, "=")
		switch name {
		case "len", "min", "max", "eq", "ne", "gt", "gte", "lt", "lte", "unique":
			return false
		default:
			return true
		}
	})
}

func indirect(value reflect.Value) reflect.Value {
	for value.Kind() == reflect.Pointer || value.Kind() == reflect.Interface {
		value = value.Elem()
	}

	return value
}

func sizeOf(one validator.FieldError) int {
	return failureSize + len(one.StructNamespace()) + len(one.Namespace())
}

// failuresOf runs check. A rule of the application can panic on a piece of a document.
func failuresOf(check func() error) (errs validator.ValidationErrors, panicked bool) {
	defer func() {
		if recover() != nil {
			panicked = true
		}
	}()

	return fieldErrors(check()), false
}

// visit checks a value that costs more than one chunk.
func (c *chunker) visit(cur reflect.Value, at *place, run runner) {
	c.size += max(at.length-freePath, 0)
	if c.size > c.limit {
		return
	}
	switch cur.Kind() {
	case reflect.Pointer:
		piece := reflect.New(cur.Type().Elem())
		c.visit(cur.Elem(), at, func(sub reflect.Value) outcome {
			piece.Elem().Set(sub)

			return run(piece)
		})
	case reflect.Interface:
		c.visit(cur.Elem(), at, run)
	case reflect.Struct:
		c.object(cur, at, run)
	case reflect.Slice, reflect.Array, reflect.Map:
		c.items(listOf(cur), at, run)
	default:
	}
}

func (c *chunker) object(cur reflect.Value, at *place, run runner) {
	piece := reflect.New(cur.Type()).Elem()
	piece.Set(cur)
	c.members(cur, piece, at, func() outcome { return run(piece) })
}

// members checks the small fields of a struct at once, along with the rules of
// the struct itself, and then each large field. piece is the copy of cur that
// run shows to v.
func (c *chunker) members(cur, piece reflect.Value, at *place, run func() outcome) {
	var large []*place
	var fields []int
	var skip []string
	small := failureSize // an upper bound for the fields that are checked at once
	for i := range cur.NumField() {
		field := cur.Type().Field(i)
		if !field.IsExported() && !embedsStruct(field) {
			continue
		}
		cost := quickCost(cur.Field(i), at.length+1+len(field.Name), chunkBytes)
		if cost <= chunkBytes {
			small += failureSize + at.length + len(field.Name) + cost

			continue
		}
		in := at.member(cur, piece, i)
		large, fields, skip = append(large, in), append(fields, i), append(skip, in.path)
	}
	if c.top == nil { // v.Var has no filter to keep it out of the large fields
		c.cut(cur, piece, fields)
	}
	switch out := c.ask(at, skip, run); {
	case out.stopped:
		c.size += failureSize

		return
	case out.unseen():
		c.askObject(cur, at, fields, skip, small)
	default:
		size := out.size
		if c.top == nil && len(fields) > 0 { // a rule on a small field may read one that is cut short
			alone, _ := c.alone(cur, at, skip)
			size = max(size, alone)
		}
		c.size += size + out.around*failureSize
	}
	if c.top == nil {
		shorten(piece) // or v would write about the small fields again with each piece of a large one
	}
	for k, i := range fields {
		if c.size > c.limit {
			return
		}
		dst := piece.Field(i)
		if !dst.CanSet() {
			c.members(cur.Field(i), dst, large[k], run)

			continue
		}
		before := reflect.New(dst.Type()).Elem()
		before.Set(dst)
		c.visit(cur.Field(i), large[k], func(sub reflect.Value) outcome {
			dst.Set(sub)

			return run()
		})
		dst.Set(before)
	}
}

// cut gives piece all of cur, with only the large fields cut short.
func (c *chunker) cut(cur, piece reflect.Value, large []int) {
	for i := range cur.NumField() {
		dst := piece.Field(i)
		switch {
		case dst.CanSet():
			dst.Set(cur.Field(i))
		case embedsStruct(cur.Type().Field(i)):
			c.cut(cur.Field(i), dst, nil)
		default:
			continue
		}
		if slices.Contains(large, i) {
			shorten(dst)
		}
	}
}

// embedsStruct reports an unexported embedded struct, whose exported fields v reads.
func embedsStruct(field reflect.StructField) bool {
	return field.Anonymous && field.Type.Kind() == reflect.Struct
}

// items checks a list, one run of its items at a time, and each large item by itself.
func (c *chunker) items(l list, at *place, run runner) {
	n := l.len()
	if at.length > freePath { // v writes the path of each item, even of one that passes
		c.size += n * (at.length - freePath)
	}
	direct := question{c: c, list: l, at: at}
	budget, alone, below := chunkBytes, false, c.below(at.rules)
	for i := 0; i < n && c.size <= c.limit; {
		if at.stop {
			return
		}
		if l.large(i, at.length) {
			item, w := l.item(i), window{c: c, list: l, at: at, index: i, run: run}
			c.visit(item, at.item(item, l.label(i), l.pathLen(i, at.length), below), w.show)
			i++

			continue
		}
		j := l.next(i, at.length, budget)
		if alone || l.array.IsValid() && !(i == 0 && j == n) {
			if !direct.ask(i, j) {
				return
			}
			i = j

			continue
		}
		piece := l.part(i, j)
		out := c.ask(at, nil, func() outcome { return run(piece) })
		own := !out.panicked && len(out.failed) == len(out.at(at)) // no place around it fails
		switch {
		case out.stopped:
			c.size += failureSize

			return
		case !out.unseen(), own && i == 0 && j == n && c.top != nil && at.depth == 0: // all of the document is there
			c.size += out.size + out.around*failureSize
			i = j
		case own && budget < maxChunk:
			budget *= 2 // for min=2000, a longer piece
		default:
			direct.out, alone, budget = out, true, chunkBytes
		}
	}
}

// askObject has v check a struct outside of its document: with the document as
// Top but the large fields cut short, and also whole but as its own Top. When a
// rule panics on both, small counts, the most that v could write.
func (c *chunker) askObject(object reflect.Value, at *place, large []int, skip []string, small int) {
	size, ok := 0, false
	if object.CanInterface() && at.parent.IsValid() {
		lite := reflect.New(object.Type()).Elem()
		c.cut(object, lite, large)
		with := contexts{c.top, pointerTo(at.parent)}
		if c.top == nil {
			with = with[1:]
		}
		size, ok = with.first(c.v, lite, "omitnil")
	}
	if !ok || len(large) > 0 {
		if alone, seen := c.alone(object, at, skip); seen {
			size, ok = max(size, alone), true
		}
	}
	if !ok {
		size = small
	}
	c.size += failureSize + size
}

// alone has v check a struct by itself, but for the fields in skip.
func (c *chunker) alone(object reflect.Value, at *place, skip []string) (size int, ok bool) {
	c.target = object.Type().Name()
	if !object.CanInterface() {
		object, c.target = at.parent, at.inParent()
	}
	c.skip = nil
	for _, path := range skip {
		c.skip = append(c.skip, strings.TrimPrefix(c.target+path[len(at.path):], "."))
	}
	out := c.weigh(func() error { return c.v.StructFiltered(pointerTo(object), c.leaveOut) })

	return out.size, !out.panicked
}

// window shows v one large item of a list. The rules of the list may want more
// than one item, so it adds neighbors until they pass.
type window struct {
	c         *chunker
	list      list
	at        *place
	index     int
	run       runner
	piece     reflect.Value // the item and its neighbors
	neighbors int
	cost      int
}

func (w *window) show(sub reflect.Value) outcome {
	c := w.c
	if !w.piece.IsValid() {
		w.piece = w.list.around(w.index)
		if w.list.array.IsValid() {
			c.waste += int(w.piece.Type().Size())
		}
	}
	run := func() outcome { return w.run(w.piece) }
	for {
		w.list.put(w.piece, w.index, 0, sub)
		out := run()
		c.waste += w.neighbors * neighborBytes
		if out.panicked || len(out.at(w.at)) == 0 {
			return out
		}
		if byTag := c.byTag(out, w.at, run); len(byTag) == 0 || c.stops(w.at, byTag) || !w.grow() {
			return out
		}
	}
}

// grow doubles the window, and reports whether there was anything to add.
func (w *window) grow() bool {
	have, want := w.neighbors, min(2*w.neighbors+1, w.list.len()-1)
	if w.list.array.IsValid() || have == want || w.cost > maxWindow || w.c.waste > maxWaste {
		return false
	}
	if w.list.keys == nil {
		piece := reflect.MakeSlice(w.piece.Type(), 1+want, 1+want)
		w.c.waste += (1 + want) * int(piece.Type().Elem().Size())
		reflect.Copy(piece, w.piece)
		w.piece = piece
	}
	for ; w.neighbors < want && w.cost <= maxWindow; w.neighbors++ {
		i := w.neighbors
		if i >= w.index {
			i++
		}
		neighbor := reflect.New(w.list.item(i).Type()).Elem()
		neighbor.Set(w.list.item(i))
		shorten(neighbor)
		w.cost += quickCost(neighbor, w.at.length, chunkBytes)
		w.list.put(w.piece, i, 1+w.neighbors, neighbor)
	}

	return true
}

// question asks v about the items of a list by the rules after dive, where the
// document can't be shown with a piece of the list in it.
type question struct {
	c      *chunker
	list   list
	at     *place
	out    outcome // why the document can't be shown
	with   contexts
	dive   string // the rules from dive on, or all of them when an alias dives
	plain  bool   // which are only for getting to the items, so v reads Parent for nothing
	ready  bool
	guess  bool // nothing shows how v gets to the items
	parent bool // the struct above knows rules that the tag doesn't show
}

// ask adds up the failures of the items from i to j. It reports whether v looks at the items at all.
func (q *question) ask(i, j int) bool {
	c := q.c
	if !q.ready {
		q.ready = true
		if !q.prepare() {
			c.size += failureSize

			return false
		}
	}
	if q.dive != "" {
		ask := q.with.ask
		if q.plain {
			ask = q.with.first
		}
		if size, ok := ask(c.v, q.list.part(i, j), q.dive); ok {
			c.size += size

			return true
		}
	}
	if q.parent {
		return q.askParent(i, j)
	}
	q.bound(i, j)

	return true
}

// bound adds what v could write at most about the items from i to j. A struct
// tells by itself what its fields fail.
func (q *question) bound(i, j int) {
	each := (j - i) * (failureSize + q.at.length)
	switch elem := q.list.whole.Type().Elem(); {
	case leadsToStruct(elem):
		if size, ok := q.with.first(q.c.v, q.list.part(i, j), "dive"); ok {
			q.c.size += each + size

			return
		}
	case isScalar(elem):
		q.c.size += each

		return
	}
	for ; i < j && q.c.size <= q.c.limit; i++ {
		q.c.size += q.list.cost(i, q.at.length)
	}
}

func leadsToStruct(t reflect.Type) bool {
	for t.Kind() == reflect.Pointer {
		t = t.Elem()
	}

	return t.Kind() == reflect.Struct
}

func isScalar(t reflect.Type) bool {
	switch t.Kind() {
	case reflect.Pointer, reflect.Interface, reflect.Struct, reflect.Slice, reflect.Array, reflect.Map:
		return false
	default:
		return true
	}
}

func (q *question) prepare() bool {
	parent := q.at.parent
	q.with = contexts{pointerTo(parent), parent.Interface()}
	_, dive, ok := q.at.rules.cut()
	q.dive, q.plain = dive, !slices.ContainsFunc(strings.Split(dive, ","), func(rule string) bool { return rule != "dive" && rule != "omitnil" })
	if q.c.top != nil && q.with[0] != q.c.top && !readsParent(dive) {
		q.with = slices.Insert(q.with, 0, q.c.top)
	}
	if ok {
		return true
	}
	// An alias can dive, and so can the rules of RegisterStructValidationMapRules, which no tag has.
	if q.c.divesByAlias(q.at.rules) {
		q.dive, q.guess = q.at.rules.text, true
	}
	q.guess = q.guess || !q.at.rules.known || q.at.rules.lacks(q.out.at(q.at))
	q.parent = q.at.path == q.at.field && q.at.shown.IsValid() && !q.list.array.IsValid()

	return q.guess || q.parent
}

// askParent has v check the items as the field of their parent alone, which
// finds rules that no tag has.
func (q *question) askParent(i, j int) bool {
	c, at := q.c, q.at
	parent := reflect.New(at.parent.Type()).Elem()
	parent.Set(at.parent)
	field := parent
	for name := range strings.SplitSeq(strings.TrimPrefix(at.path[at.base:], "."), ".") {
		field = field.FieldByName(name)
	}
	for ; field.Kind() == reflect.Pointer; field = field.Elem() {
		field.Set(reflect.New(field.Type().Elem()))
	}
	field.Set(q.list.part(i, j))
	c.target, c.skip = at.inParent(), nil
	out := c.weigh(func() error { return c.v.StructFiltered(parent.Addr().Interface(), c.leaveOut) })
	byStruct := c.structFailures(parent, c.target)
	c.size += out.size
	failed := slices.DeleteFunc(out.failed, func(one failure) bool { return slices.Contains(byStruct, one) })
	if !out.panicked && len(failed) == 0 {
		return true
	}
	if !q.guess && !at.rules.lacks(failed) {
		return false // no rule that dives is known
	}
	q.bound(i, j) // the items may be too few here, as for min=2000

	return true
}

// readsParent reports a rule of validator that compares with another field, which it finds from Parent (baked_in.go).
func readsParent(rules string) bool {
	return slices.ContainsFunc(strings.Split(rules, ","), func(rule string) bool {
		name, _, _ := strings.Cut(rule, "=")

		return strings.HasSuffix(name, "field") || strings.HasPrefix(name, "field") || strings.HasPrefix(name, "required_")
	})
}

// contexts are the values that VarWithValue can take as both Top and Parent. In
// a document those differ, so the fewest failures count.
type contexts []any

func (o *contexts) ask(v *validator.Validate, piece reflect.Value, tag string) (fewest int, ok bool) {
	var best any
	for _, other := range *o {
		errs, panicked := failuresOf(func() error { return v.VarWithValue(piece.Interface(), other, tag) })
		if panicked {
			continue
		}
		size, refused := 0, false
		for _, one := range errs {
			size += sizeOf(one)
			refused = refused || one.StructNamespace() == "" // the list itself, for min=2000 in an alias
		}
		if refused {
			continue
		}
		if !ok || size < fewest {
			best, fewest, ok = other, size, true
		}
		if size == 0 {
			return 0, true
		}
	}
	if ok {
		*o = contexts{best} // the others only cost memory from here on
	}

	return fewest, ok
}

// first asks with the first context that no rule panics on.
func (o *contexts) first(v *validator.Validate, piece reflect.Value, tag string) (size int, ok bool) {
	for i := range *o {
		one := (*o)[i : i+1]
		if size, ok = one.ask(v, piece, tag); ok {
			return size, true
		}
	}

	return 0, false
}

func pointerTo(value reflect.Value) any {
	if value.CanAddr() {
		return value.Addr().Interface()
	}
	ptr := reflect.New(value.Type())
	ptr.Elem().Set(value)

	return ptr.Interface()
}

// list is a slice, an array or a map.
type list struct {
	whole reflect.Value   // the items of an array as a slice, which can be cut
	keys  []reflect.Value // of a map
	array reflect.Value
}

func listOf(value reflect.Value) list {
	switch value.Kind() {
	case reflect.Map:
		return list{whole: value, keys: value.MapKeys()}
	case reflect.Array:
		items := reflect.MakeSlice(reflect.SliceOf(value.Type().Elem()), value.Len(), value.Len())
		reflect.Copy(items, value)

		return list{whole: items, array: value}
	default:
		return list{whole: value}
	}
}

func (l list) len() int { return l.whole.Len() }

func (l list) item(i int) reflect.Value {
	if l.keys != nil {
		return l.whole.MapIndex(l.keys[i])
	}

	return l.whole.Index(i)
}

// label is how v names the item (validator.go, case typeDive).
func (l list) label(i int) string {
	if l.keys != nil {
		return fmt.Sprintf("%v", l.keys[i])
	}
	if l.array.IsValid() {
		return strconv.Itoa(i) // an array keeps its length
	}

	return "0"
}

func (l list) pathLen(i, length int) int {
	switch {
	case l.keys == nil:
		return length + len("[]") + digitLen(i)
	case l.keys[i].Kind() == reflect.String:
		return length + len("[]") + l.keys[i].Len()
	default:
		return length + len("[]") + maxDigits
	}
}

func (l list) cost(i, length int) int {
	e := estimator{limit: chunkBytes}
	if l.keys != nil {
		e.size += failureSize + l.pathLen(i, length)
	}
	e.item(l.item(i), l.pathLen(i, length))

	return e.size
}

// large reports an item that needs more than one chunk.
func (l list) large(i, length int) bool {
	return splittable(l.item(i)) && l.cost(i, length) > chunkBytes
}

// next returns the end of the run of small items from i that budget pays for.
// It takes a short rest along, which a rule such as min=2000 would refuse.
func (l list) next(i, length, budget int) int {
	fits := func(from int) int {
		cost, j := 0, from
		for ; j < l.len() && !l.large(j, length); j++ {
			cost += l.cost(j, length)
			if j > i && cost > budget {
				break
			}
		}

		return j
	}
	j := fits(i)
	if rest := l.len() - j; rest > 0 && rest < j-i && fits(j) == l.len() {
		return l.len()
	}

	return j
}

// part is the list with only the items from i to j.
func (l list) part(i, j int) reflect.Value {
	switch {
	case l.keys != nil:
		part := reflect.MakeMapWithSize(l.whole.Type(), j-i)
		for _, key := range l.keys[i:j] {
			part.SetMapIndex(key, l.whole.MapIndex(key))
		}

		return part
	case l.array.IsValid() && i == 0 && j == l.len():
		return l.array
	default:
		return l.whole.Slice(i, j)
	}
}

// around is an empty list to put item i in. An array has a fixed length, so it keeps its other items.
func (l list) around(i int) reflect.Value {
	switch {
	case l.keys != nil:
		return reflect.MakeMapWithSize(l.whole.Type(), 1)
	case l.array.IsValid():
		piece := reflect.New(l.array.Type()).Elem()
		for k := range piece.Len() {
			if k != i {
				piece.Index(k).Set(l.array.Index(k))
				shorten(piece.Index(k))
			}
		}

		return piece
	default:
		return reflect.MakeSlice(l.whole.Type(), 1, 1)
	}
}

// put sets item i of the list, which stands at index in piece.
func (l list) put(piece reflect.Value, i, index int, item reflect.Value) {
	switch {
	case l.keys != nil:
		piece.SetMapIndex(l.keys[i], item)
	case l.array.IsValid():
		piece.Index(i).Set(item)
	default:
		piece.Index(index).Set(item)
	}
}

func splittable(v reflect.Value) bool {
	switch v = indirect(v); v.Kind() {
	case reflect.Struct:
		return !v.Type().ConvertibleTo(timeType)
	case reflect.Slice, reflect.Array, reflect.Map:
		return v.Len() > 0
	default:
		return false
	}
}

// shorten cuts the long lists in value, which can be set, to one item each,
// without touching what the caller holds.
func shorten(value reflect.Value) {
	if quickCost(value, 0, liteBytes) <= liteBytes {
		return
	}
	fresh := func(from reflect.Value) reflect.Value {
		to := reflect.New(from.Type()).Elem()
		to.Set(from)
		shorten(to)

		return to
	}
	switch value.Kind() {
	case reflect.Pointer:
		value.Set(fresh(value.Elem()).Addr())
	case reflect.Interface:
		value.Set(fresh(value.Elem()))
	case reflect.Struct:
		for i := range value.NumField() {
			if value.Field(i).CanSet() || embedsStruct(value.Type().Field(i)) {
				shorten(value.Field(i))
			}
		}
	case reflect.Array:
		for i := range value.Len() {
			shorten(value.Index(i))
		}
	case reflect.Slice:
		one := reflect.MakeSlice(value.Type(), 1, 1)
		one.Index(0).Set(fresh(value.Index(0)))
		value.Set(one)
	case reflect.Map:
		one := reflect.MakeMapWithSize(value.Type(), 1)
		iter := value.MapRange()
		iter.Next()
		one.SetMapIndex(iter.Key(), fresh(iter.Value()))
		value.Set(one)
	default:
	}
}

// rules is the tag that v reads at a place, as far as the struct's tag shows it.
type rules struct {
	text  string
	known bool // not known below a dive that no tag shows
}

// tagRules reads a field's rules. SetTagName can give their key any name, so
// it takes the first tag that has a dive, or else every tag that isn't a
// format's.
func tagRules(tag reflect.StructTag) rules {
	var all []string
	for key, value := range tags(string(tag)) {
		switch key {
		case "json", "xml", "yaml", "toml", "toon":
			continue
		}
		if slices.Contains(strings.Split(value, ","), "dive") {
			return rules{value, true}
		}
		all = append(all, value)
	}

	return rules{strings.Join(all, ","), true}
}

// tags yields the key:"value" pairs of a struct tag, as reflect.StructTag.Lookup reads them.
func tags(tag string) func(yield func(key, value string) bool) {
	return func(yield func(key, value string) bool) {
		for {
			tag = strings.TrimLeft(tag, " ")
			key, rest, ok := strings.Cut(tag, ":")
			if !ok {
				return
			}
			quoted, err := strconv.QuotedPrefix(rest)
			if err != nil {
				return
			}
			value, err := strconv.Unquote(quoted)
			if err != nil || !yield(key, value) {
				return
			}
			tag = rest[len(quoted):]
		}
	}
}

// cut splits the rules in those before the first dive and those from it on.
func (r rules) cut() (before, dive string, ok bool) {
	parts := strings.Split(r.text, ",")
	i := slices.Index(parts, "dive")
	if i < 0 {
		return r.text, "", false
	}

	return strings.Join(parts[:i], ","), strings.Join(parts[i:], ","), true
}

// below is the rules of an item: those after dive, without the ones for a map's keys.
func (c *chunker) below(r rules) rules {
	_, dive, ok := r.cut()
	if !ok {
		return rules{known: r.known && !c.divesByAlias(r)}
	}
	parts := strings.Split(dive, ",")[1:]
	if end := slices.Index(parts, "endkeys"); end >= 0 && parts[0] == "keys" {
		parts = parts[end+1:]
	}

	return rules{strings.Join(parts, ","), true}
}

func (c *chunker) divesByAlias(r rules) bool {
	return slices.ContainsFunc(strings.Split(r.text, ","), c.aliasDives)
}

// lacks reports a failure of a rule that isn't one of these.
func (r rules) lacks(failed []failure) bool {
	return slices.ContainsFunc(failed, func(one failure) bool {
		return !slices.ContainsFunc(strings.Split(r.text, ","), func(part string) bool {
			name, _, _ := strings.Cut(part, "=")

			return part == one.alias || name == one.alias || name == one.rule
		})
	})
}

// aliasDives probes whether token is a registered alias that expands to dive,
// matching validator's exact dive panic text so custom slice rules (such as
// sorted) that panic on an int are not mistaken for a dive.
func (c *chunker) aliasDives(token string) bool {
	divePanic, errs := c.probe(1, token)
	if divePanic {
		return true
	}
	if len(errs) == 0 || errs[0].Tag() == errs[0].ActualTag() {
		return false
	}
	if n, err := strconv.Atoi(errs[0].Param()); err == nil {
		if dives, e := c.probe(n, token); dives || len(e) == 0 {
			return dives
		}
	}
	divePanic, _ = c.probe(math.MaxInt, token)

	return divePanic
}

func (c *chunker) probe(sample int, token string) (divePanic bool, errs validator.ValidationErrors) {
	defer func() {
		if r := recover(); r != nil {
			divePanic = r == divePanicMsg
		}
	}()

	return false, fieldErrors(c.v.Var(sample, token))
}
