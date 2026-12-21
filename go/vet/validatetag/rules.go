package validatetag

// validatorVersion is the go-playground/validator release the rules below
// follow; TestRulesMatchValidator keeps them equal to its built-in rules.
const validatorVersion = "v10.30.6"

// kind is a field's kind as validator's rules switch on it, after pointers.
type kind uint16

const (
	kString kind = 1 << iota
	kInt
	kUint
	kFloat
	kBool
	kSlice
	kArray
	kMap
	kTime // time.Time
)

// kinds is a set of kinds.
type kinds uint16

func of(ks ...kind) kinds {
	var s kinds
	for _, k := range ks {
		s |= kinds(k)
	}

	return s
}

func (s kinds) has(k kind) bool { return s&kinds(k) != 0 }

var (
	number = of(kInt, kUint, kFloat)
	list   = of(kSlice, kArray, kMap)
	size   = of(kString) | list | number
)

// param is what a rule's parameter holds.
type param uint8

const (
	pText    param = iota // free text, or none
	pNumber               // a number, read by the field's kind
	pValues               // space-separated values, compared with the field
	pField                // a field of the same struct
	pFields               // space-separated fields of the same struct
	pPairs                // field value pairs
	pUnique               // none, or a field of the list's struct elements
	pSpiceDB              // none, permission, type or id
)

// rule is what validator needs of a rule: the field kinds it handles
// (anything else panics; 0 means every kind) and its parameter.
type rule struct {
	kinds kinds
	param param
}

// rules holds validator's built-in rules and aliases. Most take any kind and
// free text; the others are listed by what panics or never matches.
var rules = func() map[string]rule {
	m := map[string]rule{
		"len": {size, pNumber},
		"eq":  {size | of(kBool), pNumber},
		"ne":  {size | of(kBool), pNumber},
		"min": {size | of(kTime), pNumber},
		"max": {size | of(kTime), pNumber},
		"gt":  {size | of(kTime), pNumber},
		"gte": {size | of(kTime), pNumber},
		"lt":  {size | of(kTime), pNumber},
		"lte": {size | of(kTime), pNumber},

		"oneof":    {of(kString, kInt, kUint), pValues},
		"noneof":   {of(kString, kInt, kUint), pValues},
		"unique":   {0, pUnique},
		"spicedb":  {0, pSpiceDB},
		"port":     {of(kInt, kUint), pText},
		"json":     {of(kString, kSlice), pText},
		"latitude": {of(kString) | number, pText}, "longitude": {of(kString) | number, pText},

		"luhn_checksum":              {of(kString, kInt, kUint), pText},
		"iso3166_1_alpha_numeric":    {of(kString, kInt, kUint), pText},
		"iso3166_1_alpha_numeric_eu": {of(kString, kInt, kUint), pText},
		"iso4217_numeric":            {of(kInt, kUint), pText},

		"eqfield": {0, pField}, "nefield": {0, pField},
		"gtfield": {0, pField}, "gtefield": {0, pField},
		"ltfield": {0, pField}, "ltefield": {0, pField},
		"fieldcontains": {0, pField}, "fieldexcludes": {0, pField},
		"postcode_iso3166_alpha2_field": {0, pField},

		"required_with": {0, pFields}, "required_with_all": {0, pFields},
		"required_without": {0, pFields}, "required_without_all": {0, pFields},
		"excluded_with": {0, pFields}, "excluded_with_all": {0, pFields},
		"excluded_without": {0, pFields}, "excluded_without_all": {0, pFields},

		"required_if": {0, pPairs}, "required_unless": {0, pPairs},
		"excluded_if": {0, pPairs}, "excluded_unless": {0, pPairs},
		"skip_unless": {0, pPairs},
	}
	for _, name := range []string{
		"oneofci", "noneofci", "eq_ignore_case", "ne_ignore_case",
		"url", "http_url", "https_url", "uri", "origin",
		"file", "filepath", "dir", "dirpath",
		"datetime", "timezone", "lowercase", "uppercase",
		"bcp47_language_tag", "bcp47_strict_language_tag", "urn_rfc8141", "urn_rfc2141",
		"image", "mimetype", // read the file the field names
	} {
		m[name] = rule{of(kString), pText}
	}
	for _, name := range []string{
		// Cross-struct rules name a field of the top-level struct, which a
		// struct type alone cannot tell.
		"eqcsfield", "necsfield", "gtcsfield", "gtecsfield", "ltcsfield", "ltecsfield",

		"required", "isdefault",
		"alpha", "alphaspace", "alphanum", "alphanumspace", "alphaunicode", "alphanumunicode",
		"boolean", "numeric", "number", "hexadecimal",
		"hexcolor", "rgb", "rgba", "hsl", "hsla", "cmyk", "e164", "email",
		"base32", "base64", "base64url", "base64rawurl",
		"contains", "containsany", "containsrune", "excludes", "excludesall", "excludesrune",
		"startswith", "endswith", "startsnotwith", "endsnotwith",
		"isbn", "isbn10", "isbn13", "issn", "eth_addr", "eth_addr_checksum", "btc_addr", "btc_addr_bech32",
		"uuid", "uuid3", "uuid4", "uuid5", "uuid7", "uuid_rfc4122", "uuid3_rfc4122", "uuid4_rfc4122", "uuid5_rfc4122",
		"ulid", "md4", "md5", "sha256", "sha384", "sha512", "ripemd128", "ripemd160", "tiger128", "tiger160", "tiger192",
		"ascii", "printascii", "multibyte", "datauri", "ssn",
		"ipv4", "ipv6", "ip", "cidrv4", "cidrv6", "cidr", "tcp4_addr", "tcp6_addr", "tcp_addr",
		"udp4_addr", "udp6_addr", "udp_addr", "ip4_addr", "ip6_addr", "ip_addr", "unix_addr", "uds_exists",
		"mac", "hostname", "hostname_rfc1123", "hostname_label", "fqdn", "html", "html_encoded", "url_encoded",
		"jwt", "hostname_port", "iso3166_1_alpha2", "iso3166_1_alpha2_eu", "iso3166_1_alpha3", "iso3166_1_alpha3_eu",
		"iso3166_2", "iso4217", "postcode_iso3166_alpha2",
		"bic_iso_9362_2014", "bic", "semver", "dns_rfc1035_label", "credit_card", "cve",
		"mongodb", "mongodb_connection_string", "cron", "ein", "duration", "validateFn",

		// Aliases.
		"iscolor", "country_code", "eu_country_code",
	} {
		m[name] = rule{}
	}

	return m
}()

// keywords are the tags validator handles itself, outside its rule table.
var keywords = []string{"dive", "keys", "endkeys", "omitempty", "omitzero", "omitnil", "structonly", "nostructlevel"}
