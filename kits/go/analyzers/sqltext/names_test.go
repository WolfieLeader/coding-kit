package sqltext

import (
	"regexp"
	"strings"
	"testing"
)

func TestNames(t *testing.T) {
	t.Parallel()

	for name, tt := range map[string]struct {
		pattern *regexp.Regexp
		yes, no string
	}{
		"holds SQL": {holdsSQL, "sqlText listQuery stmt statement clause where pred condition expr", "name order"},
		"settings":  {settings, "Config options Opts Settings RetentionPolicy", "PolicyHolder User"},
		"checks": {
			checks, "Valid isValid mustValidate Allowed known ParseOrder match MatchString Atoi",
			"invalidate unknown reparse Itoa",
		},
		"lenient": {
			lenient, "net/http net/mail net/textproto net/url encoding/json flag go/token html mime/multipart path/filepath text/template unicode/utf8",
			"net net/netip regexp github.com/google/uuid goose",
		},
		"decodes": {decodes, "Decode json.Unmarshal ShouldBindJSON", "Encode Marshal"},
		"hands on": {
			handsOn, `strings.TrimSpace (*strings.Reader).Read (*bytes.Buffer).String io.ReadAll maps.Keys path.Join path/filepath.Base slices.Sorted
				strconv.Quote strconv.Unquote (*encoding/base64.Encoding).DecodeString encoding/hex.DecodeString html.UnescapeString regexp.QuoteMeta`,
			"strconv.Itoa encoding/hex.EncodeToString html.EscapeString (*regexp.Regexp).FindString",
		},
		"quoters": {
			quoters, "(github.com/jackc/pgx/v5.Identifier).Sanitize github.com/lib/pq.QuoteIdentifier github.com/lib/pq.QuoteLiteral (*gorm.io/gorm.Statement).Quote",
			"html.EscapeString net/url.QueryEscape strconv.Quote github.com/uptrace/bun.Safe example.com/db.QuoteIdentifier (*github.com/jackc/pgx/v5/pgconn.PgConn).EscapeString",
		},
		"escapers": {
			escapers, "(*github.com/jackc/pgx/v5/pgconn.PgConn).EscapeString", "html.EscapeString github.com/lib/pq.QuoteLiteral",
		},
		"leaves a name": {leavesName, `[^\w.]+ [^a-zA-Z0-9_]* [^\w\.\*\_\@] [^\d]`, `[^\w-]+ [^\w#] [^\w$] [^\w'] [^A-z] [^#-z] [\w]+ [^\w]+|x [^\s]+ \W+`},
		"leaves no quote": {
			leavesNoQuote, `[^\w.-]+ [^-\w]+ [^\w\.\*\-\_\@\#]+ [^a-z0-9$-]+`, `[^\w'] [^\w"] [^#-z]+ [^.-z] [^A-z-]+ [^\w\\] [^\w\s] [^\w ]`,
		},
		"escapes": {escapes, "html.EscapeString net/url.QueryEscape net/url.PathEscape", "net/url.QueryUnescape encoding/json.HTMLEscape"},
		"plain":   {plain, "time strconv math/rand crypto/sha256 hash/fnv encoding/hex encoding/base64 embed os runtime/debug", "encoding/json text timeseries"},
		"stops":   {stops, "os.Exit runtime.Goexit", "exited Exit cli.Exit"},
		"fatal":   {fatal, "Fatal Fatalf Fatalln Fatalw FatalFn FatalContext Panic Panicf Panicln", "Print Fatalities fatal DPanic PanicMode"},
		"driver":  {drivers, "database/sql github.com/jmoiron/sqlx github.com/jackc/pgx/v5 github.com/jackc/pgx/v5/pgxpool", "database/sql/driver github.com/jackc/pgconn"},
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()

			for word := range strings.FieldsSeq(tt.yes) {
				if !tt.pattern.MatchString(word) {
					t.Errorf("%s doesn't match %q", tt.pattern, word)
				}
			}

			for word := range strings.FieldsSeq(tt.no) {
				if tt.pattern.MatchString(word) {
					t.Errorf("%s matches %q", tt.pattern, word)
				}
			}
		})
	}

	for word, want := range map[string]bool{
		"quotedColumn": true, "escapedName": true, "sanitized": true, "column": false, "quote": false,
		"unquotedName": false, "unescaped": false, "unsanitized": false,
	} {
		if saysSafe(word) != want {
			t.Errorf("saysSafe(%q) = %t", word, !want)
		}
	}
}
