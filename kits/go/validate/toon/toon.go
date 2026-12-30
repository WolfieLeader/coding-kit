// Package toon checks a TOON document as validate.Parse checks JSON: the same
// json tags, rules, paths and codes. github.com/toon-format/toon-go reads it in
// strict mode, so a length that does not match its rows, a repeated key, a
// misaligned line, nesting past 64 levels, or rows that repeat far more than
// the document holds fail as malformed. TOON has one number type, as JavaScript
// does: a whole number up to 2^53 - 1 fills an integer field, and one past it
// may have been rounded, so it fills only a float field.
package toon

import (
	"bytes"
	"math"
	"net/http"
	"strconv"
	"strings"

	"github.com/go-playground/validator/v10"
	gotoon "github.com/toon-format/toon-go"

	"github.com/WolfieLeader/coding-kit/kits/go/validate"
)

// Parse decodes data, one TOON document, into a T and checks it.
func Parse[T any](v *validator.Validate, data []byte) (T, error) {
	if tooExpensive(data) {
		var zero T

		return zero, &validate.Error{Status: http.StatusBadRequest, Issues: []validate.Issue{{Code: "malformed"}}}
	}
	doc, err := gotoon.Decode(data, gotoon.WithStrictMode(true))
	if err != nil || written(doc) > max(validate.MaxBody, maxRowRatio*len(data)) {
		var zero T

		return zero, &validate.Error{Status: http.StatusBadRequest, Issues: []validate.Issue{{Code: "malformed"}}}
	}

	return validate.ParseValue[T](v, integers(doc))
}

// maxRowRatio is how many times its size a document past MaxBody may grow to
// when each row has its keys written out. A table names its columns once, so
// 1,000 rows under one key of 200 KB would take 1.6 GB.
const maxRowRatio = 10

// maxDepth caps indentation depth and nested field-group brace depth in TOON
// headers. toon-go parses nested field groups recursively with quadratic work
// per level, and allocates one map per brace group for every row.
const (
	maxDepth   = 64
	indentSize = 2
)

type headerCost struct {
	declared   int
	keyed      bool
	delim      byte
	openBraces int
	fields     int
	keyBytes   int
	rowDepth   int
}

type precheck struct {
	budget       int
	mapBudget    int
	totalMaps    int
	totalWritten int
	active       bool
	activeRows   int
	hdr          headerCost
	items        [maxDepth + 3]bool // whether a "- " at this depth starts a list item, and not a key
}

// tooExpensive pre-scans data before gotoon.Decode runs, rejecting deep
// indentation, deep header brace nesting, and tabular/keyed headers whose row
// expansion would blow the memory or CPU budget before written(doc) can run.
func tooExpensive(data []byte) bool {
	data = bytes.TrimPrefix(data, []byte{0xef, 0xbb, 0xbf})
	p := precheck{
		budget:    max(validate.MaxBody, maxRowRatio*len(data)),
		mapBudget: max(validate.MaxBody/4, len(data)/4),
	}
	for len(data) > 0 {
		var raw []byte
		raw, data, _ = bytes.Cut(data, []byte{'\n'})
		if p.scanLine(string(raw)) {
			return true
		}
	}

	return p.flush()
}

func (p *precheck) scanLine(line string) bool {
	line = strings.TrimRight(strings.TrimSuffix(line, "\r"), " ")
	spaces := 0
	for spaces < len(line) && line[spaces] == ' ' {
		spaces++
	}
	if spaces == len(line) || line[spaces] == '#' {
		return false
	}
	depth := spaces / indentSize
	if depth > maxDepth {
		return true
	}
	content := line[spaces:]
	if p.active {
		if depth == p.hdr.rowDepth && isTabularRow(content, p.hdr) {
			p.activeRows++

			return p.exceeds(p.activeRows, p.hdr)
		}
		if p.flush() {
			return true
		}
	}
	content, scope := p.open(content, depth)
	hdr, tooDeep, ok := parseHeaderCost(content, scope, p.budget)
	if tooDeep {
		return true
	}
	if !ok {
		return false
	}
	if p.exceeds(hdr.declared, hdr) {
		return true
	}
	p.active, p.activeRows, p.hdr = true, 0, hdr

	return false
}

// open returns the content of a line that isn't a row, without the dash of a
// list item, and the depth of what stands below it. The first key of an item
// stands one level deeper than its dash (toon-go decoder.go parseListItem), so
// its rows do too, and the item's next key stands where the rows of a key
// "- a" would.
func (p *precheck) open(content string, depth int) (string, int) {
	scope := depth + 1
	if p.items[depth] && (content == "-" || strings.HasPrefix(content, "- ")) {
		content = strings.TrimLeft(content[1:], " ")
		if !strings.HasPrefix(content, "[") {
			p.items[scope] = false
			scope++
		}
	}
	p.items[scope] = opensList(content)

	return content, scope
}

// opensList reports a header such as "tags[2]:", whose items follow on lines of their own.
func opensList(content string) bool {
	bracket := indexUnquoted(content, '[')
	if bracket < 0 || indexUnquoted(content, ':') < bracket {
		return false
	}
	_, after, found := strings.Cut(content[bracket+1:], "]")

	return found && after == ":"
}

func (p *precheck) flush() bool {
	if !p.active {
		return false
	}
	p.active = false
	rows := max(p.hdr.declared, p.activeRows)
	if p.exceeds(rows, p.hdr) {
		return true
	}
	p.totalMaps += rows * p.hdr.openBraces
	p.totalWritten += rows * rowWrittenCost(p.hdr)

	return false
}

func (p *precheck) exceeds(rows int, h headerCost) bool {
	if rows <= 0 {
		return false
	}
	if rows > (p.mapBudget-p.totalMaps)/h.openBraces {
		return true
	}

	return rows > (p.budget-p.totalWritten)/rowWrittenCost(h)
}

func rowWrittenCost(h headerCost) int {
	return max(1+h.keyBytes+h.fields, h.openBraces+h.fields)
}

func isTabularRow(content string, h headerCost) bool {
	if h.keyed {
		return indexUnquoted(content, ':') >= 0
	}
	colon := indexUnquoted(content, ':')
	if colon < 0 {
		return true
	}
	delim := indexUnquoted(content, h.delim)

	return delim >= 0 && delim < colon
}

func parseHeaderCost(content string, rowDepth, budget int) (headerCost, bool, bool) {
	bracket := indexUnquoted(content, '[')
	if bracket < 0 {
		return headerCost{}, false, false
	}
	colon := indexUnquoted(content, ':')
	if colon < 0 || colon < bracket {
		return headerCost{}, false, false
	}
	segment, after, found := strings.Cut(content[bracket+1:], "]")
	if !found || !strings.HasPrefix(after, "{") {
		return headerCost{}, false, false
	}
	declared, keyed, delim, ok := parseBracket(segment)
	if !ok {
		return headerCost{}, false, false
	}
	openBraces, fields, keyBytes, maxBraceDepth, fieldLen, tooDeep := scanFieldList(after, delim)
	if tooDeep || maxBraceDepth*fieldLen > budget {
		return headerCost{}, true, false
	}
	if openBraces == 0 {
		return headerCost{}, false, false
	}

	return headerCost{
		declared:   declared,
		keyed:      keyed,
		delim:      delim,
		openBraces: openBraces,
		fields:     fields,
		keyBytes:   keyBytes,
		rowDepth:   rowDepth,
	}, false, true
}

func parseBracket(segment string) (int, bool, byte, bool) {
	digits := 0
	for digits < len(segment) && segment[digits] >= '0' && segment[digits] <= '9' {
		digits++
	}
	if digits == 0 || (digits > 1 && segment[0] == '0') {
		return 0, false, ',', false
	}
	length, err := strconv.Atoi(segment[:digits])
	if err != nil {
		length = math.MaxInt
	}
	rest := segment[digits:]
	keyed := false
	if after, ok := strings.CutPrefix(rest, ":"); ok {
		keyed = true
		rest = after
	}
	switch rest {
	case "":
		return length, keyed, ',', true
	case "\t":
		return length, keyed, '\t', true
	case "|":
		return length, keyed, '|', true
	default:
		return 0, false, ',', false
	}
}

func scanFieldList(s string, delim byte) (openBraces, fields, keyBytes, maxBraceDepth, fieldLen int, tooDeep bool) {
	depth, delimiters := 0, 0
	inQuotes := false
	for i := 0; i < len(s); i++ {
		c := s[i]
		if inQuotes {
			switch c {
			case '\\':
				i++
			case '"':
				inQuotes = false
			default:
				keyBytes++
			}

			continue
		}
		switch c {
		case '"':
			inQuotes = true
		case '{':
			depth++
			if depth > maxDepth {
				return 0, 0, 0, depth, i + 1, true
			}
			openBraces++
			maxBraceDepth = max(maxBraceDepth, depth)
		case '}':
			depth--
			if depth == 0 {
				return openBraces, openBraces + delimiters, keyBytes, maxBraceDepth, i + 1, false
			}
		case ' ':
		default:
			if c == delim {
				delimiters++
			} else {
				keyBytes++
			}
		}
	}

	return 0, 0, 0, maxBraceDepth, len(s), false
}

func indexUnquoted(s string, target byte) int {
	inQuotes := false
	for i := 0; i < len(s); i++ {
		c := s[i]
		if inQuotes {
			switch c {
			case '\\':
				i++
			case '"':
				inQuotes = false
			}

			continue
		}
		if c == '"' {
			inQuotes = true

			continue
		}
		if c == target {
			return i
		}
	}

	return -1
}

// written is about v's size as JSON.
func written(v any) int {
	size := 1
	switch v := v.(type) {
	case string:
		size += len(v)
	case map[string]any:
		for key, item := range v {
			size += len(key) + written(item)
		}
	case []any:
		for _, item := range v {
			size += written(item)
		}
	}

	return size
}

// maxSafe is the largest integer below which a float64 holds every integer
// exactly: JavaScript's Number.MAX_SAFE_INTEGER.
const maxSafe = 1<<53 - 1

// integers turns each float64 that holds a whole number up to maxSafe into an
// int64, since toon-go decodes every number as a float64.
func integers(v any) any {
	switch v := v.(type) {
	case float64:
		if math.Abs(v) <= maxSafe && math.Trunc(v) == v {
			return int64(v)
		}
	case map[string]any:
		for key, item := range v {
			v[key] = integers(item)
		}
	case []any:
		for i, item := range v {
			v[i] = integers(item)
		}
	}

	return v
}
