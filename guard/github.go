package guard

import (
	"encoding/json/jsontext"
	"encoding/json/v2"
	"os"
	"regexp"
	"slices"
	"strconv"
	"strings"
)

// ghBlocked are the gh subcommands that change a shared repository, its
// settings, releases, or secrets (cli.github.com/manual/gh). Every gh repo
// edit flag changes a setting. gh release create and edit are ghRelease's.
var ghBlocked = map[string][]string{
	"repo":     {"delete", "archive", "rename", "edit"},
	"workflow": {"run", "enable", "disable"},
	"release":  {"delete", "delete-asset", "upload"},
	"secret":   {"set", "delete", "remove"},
	"variable": {"set", "delete", "remove"},
}

// ghAPIValues are the gh api options whose value is the next word
// (gh api --help, plus global -R/--repo/-h).
var ghAPIValues = []string{
	"-X", "--method", "-f", "--raw-field", "-F", "--field", "--input", "-H", "--header", "-q", "--jq", "-t",
	"--template", "--cache", "-p", "--preview", "-h", "--hostname", "-R", "--repo",
}

// ghMutations are the GraphQL mutations that merge, commit, move or delete a
// branch, or change a repository or its rules
// (docs.github.com/en/graphql/reference/mutations).
var ghMutations = []string{
	"mergePullRequest", "mergeBranch", "createCommitOnBranch", "enablePullRequestAutoMerge", "updateRefs", "updateRef", "deleteRef", "BranchProtectionRule", "Ruleset",
	"deleteRepository", "updateRepository", "archiveRepository",
}

// gh checks the GitHub CLI. Its help is --help: -h is --hostname in gh
// auth (gh auth token --help).
func (c *checker) gh(k *call) error {
	a := k.args()
	ops := operands(a, toolValues["gh"])

	if len(ops) == 0 || hasWord(a, "--help") {
		return nil
	}

	if err := c.table(k); err != nil {
		return err
	}

	group, sub, err := ghCommand(ops)
	if err != nil {
		return err
	}

	if err := ghLabels(group, sub, a, ops); err != nil {
		return err
	}

	switch {
	case group == "api":
		return c.ghAPI(k)
	case group == "auth" && (sub == "token" || sub == "git-credential" || sub == "status" && hasOpt(a, "-t|--show-token")):
		// table blocks these to the terminal; to a pipe, a file, or a $( )
		// the token reaches curl, which the gh rules do not see.
		return deny(famSecrets, "gh auth %s %s; use gh commands, which the guard checks", sub, ghToken)
	case group == "alias" && (sub == "set" || sub == "import"), group == "extension" && sub == "exec":
		return deny(famGitHub, "gh %s %s runs commands the guard cannot see; run the gh command itself", group, sub)
	case group == "ruleset" && sub != "" && !slices.Contains(ghRulesetReads, sub):
		return deny(famGitHub, "gh ruleset %s changes the repository's rules; ask the user to do it", sub)
	case group == "pr" && sub == "review" && approves(a):
		// pkg/cmd/pr/review/review.go:182 at gh v2.107.0.
		return deny(famGitHub, "gh pr review --approve %s; review with --comment, and let the user approve", approvesAs)
	case slices.Contains([]string{"pr", "issue", "discussion"}, group) && slices.Contains(ghPosts, sub):
		return c.ghText(k, "gh "+group+" "+sub, [2]string{"-b", "--body"}, [2]string{"-F", "--body-file"})
	case group == "release" && (sub == "create" || sub == "edit"):
		return c.ghRelease(k, sub)
	case group == "pr" && sub == "merge":
		return deny(famGitHub, "gh pr merge merges into a shared branch; ask the user to review and merge it")
	case slices.Contains(ghBlocked[group], sub):
		return deny(famGitHub, "gh %s %s changes the repository for everyone; ask the user to do it", group, sub)
	}

	return nil
}

// ghToken ends the denial of a command that hands out gh's token.
const ghToken = "hands the user's GitHub token to the command, which can approve, label, or merge with it where the guard cannot see"

// ghGroups are gh's commands at gh v2.107.0 (pkg/cmd/root/root.go:136-181
// and its help topics), each alias mapped to its name: rs
// (pkg/cmd/ruleset/ruleset.go:20), cs, ext and extensions, at, a11y,
// skills, and agent, agents, and agent-tasks. Any other word is an alias
// or an extension, which runs what the guard cannot see.
var ghGroups = map[string]string{
	"rs": "ruleset", "cs": "codespace", "ext": "extension", "extensions": "extension", "at": "attestation",
	"a11y": "accessibility", "skills": "skill", "agent": "agent-task", "agents": "agent-task", "agent-tasks": "agent-task",
}

// ghNames are gh's command names, which ghGroups' aliases map to.
var ghNames = strings.Fields("accessibility actions agent-task alias api attestation auth browse cache codespace completion " +
	"config copilot credits discussion event extension gist gpg-key help issue label licenses org pr preview project release " +
	"repo ruleset run search secret send-telemetry skill ssh-key status variable version workflow " +
	"environment exit-codes formatting mintty reference telemetry")

// ghSubs are the subcommand aliases of gh v2.107.0, mapped to their
// names: new is create (pkg/cmd/pr/create/create.go:284,
// pkg/cmd/issue/create/create.go:123, pkg/cmd/release/create/create.go:161),
// ls is list, and co is checkout (pkg/cmd/pr/checkout/checkout.go:64).
var ghSubs = map[string]string{"new": "create", "ls": "list", "co": "checkout"}

// ghCommand returns a gh command's group and subcommand by their names,
// or blocks one the guard cannot read or does not know. gh api's endpoint
// and gh browse's target may be any word.
func ghCommand(ops []word) (group, sub string, err error) {
	group = ops[0].s
	if g, ok := ghGroups[group]; ok {
		group = g
	}

	switch {
	case !ops[0].known:
		return "", "", deny(famGitHub, "cannot read the gh command %s; name it", ops[0].s)
	case len(ops) > 1 && !ops[1].known && group != "api" && group != "browse" && group != "help":
		return "", "", deny(famGitHub, "cannot read the gh command %s %s; name it", group, ops[1].s)
	case group == "stack" && len(ops) > 1 && slices.Contains(ghStackReads, ops[1].s):
		return group, ops[1].s, nil
	case !slices.Contains(ghNames, group):
		return "", "", deny(famGitHub, "gh %s is not a gh command the guard knows; an alias or an extension runs what it cannot see, so run the gh command itself", group)
	case len(ops) > 1:
		sub = ops[1].s
		if s, ok := ghSubs[sub]; ok {
			sub = s
		}
	}

	return group, sub, nil
}

// approves reports whether gh pr review approves: -a, --approve, or a
// value attached with = that pflag reads as true (strconv.ParseBool, at
// pflag v1.1.0's bool.go:31, which gh v2.107.0 uses). A value the guard
// cannot read may be true.
func approves(a []word) bool {
	var rest []word

	for _, w := range a {
		v, ok := strings.CutPrefix(w.s, "--approve=")
		if !ok {
			v, ok = strings.CutPrefix(w.s, "-a=")
		}

		if !ok {
			rest = append(rest, w)

			continue
		}

		if b, err := strconv.ParseBool(v); !w.known || err != nil || b {
			return true
		}
	}

	return flag(rest, "a", "bFcrR", "--approve")
}

// ghRulesetReads are the gh ruleset subcommands, which only read
// (pkg/cmd/ruleset at gh v2.107.0: list, alias ls, view, check). Any other
// is a later gh's, and may write.
var ghRulesetReads = []string{"list", "view", "check"}

// ghStackReads are the subcommands of the gh stack extension
// (github/gh-stack v0.3.0) that merge and push nothing: link records open
// pull requests as a stack, and view shows it. Its merge, push, submit and
// sync stay blocked with every other extension.
var ghStackReads = []string{"link", "view"}

// ghCritical ends the denial of a change to the critical label, which
// marks that the owner has read the diff.
const ghCritical = "changes the critical label, which marks that the owner has read the diff; ask the user to do it"

// criticalWord finds the critical label in a gh api call; GitHub matches
// label names without case.
var criticalWord = regexp.MustCompile(`(?i)\bcritical\b`)

// ghLabelMutations name labels by ID in GraphQL, so the guard cannot tell
// the critical label from them (docs.github.com/en/graphql/reference/mutations).
var ghLabelMutations = regexp.MustCompile(`Labelable|labelIds|(create|update|delete)Label\b`)

// ghLabels blocks a gh command that adds, removes, creates, renames, or
// deletes the critical label: --add-label and --remove-label of pr and
// issue edit (pkg/cmd/pr/edit/edit.go:254-255 at gh v2.107.0), -l of
// create (pkg/cmd/pr/create/create.go:405), and gh label create, edit
// (-n, pkg/cmd/label/edit.go:70), delete, and clone.
func ghLabels(group, sub string, a, ops []word) error {
	var names []word

	switch {
	case (group == "pr" || group == "issue") && sub == "edit":
		names = append(optValues(a, "--add-label", "--add-label"), optValues(a, "--remove-label", "--remove-label")...)
	case (group == "pr" || group == "issue") && sub == "create":
		names = optValues(a, "-l", "--label")
	case group == "label" && sub == "clone":
		return deny(famGitHub, "gh label clone copies labels the guard cannot see, which may include critical; ask the user to do it")
	case group == "label" && slices.Contains([]string{"create", "edit", "delete"}, sub):
		names = optValues(a, "-n", "--name")
		names = append(names, ops[2:]...)
	}

	for _, n := range names {
		if !n.known {
			return deny(famGitHub, "cannot read the labels gh %s %s changes, which may include critical; name them", group, sub)
		}

		if slices.ContainsFunc(strings.Split(n.s, ","), func(l string) bool { return strings.EqualFold(strings.TrimSpace(l), "critical") }) {
			return deny(famGitHub, "gh %s %s %s", group, sub, ghCritical)
		}
	}

	return nil
}

// apiLabels blocks a gh api write that changes the critical label, that
// replaces an issue's labels, which can drop it, or a GraphQL mutation
// that names labels by ID (docs.github.com/en/rest/issues/labels). A pull
// request's labels are its issue's.
func apiLabels(method, p, fields string) error {
	segs := strings.Split(p, "/")
	labels := strings.Contains(p, "/labels")
	issue := len(segs) >= 4 && len(segs) <= 5 && segs[0] == "repos" && segs[3] == "issues" && strings.Contains(fields, "labels")
	named := criticalWord.MatchString(fields) || slices.ContainsFunc(segs, func(s string) bool { return strings.EqualFold(s, "critical") })

	switch {
	case p == "graphql" && strings.Contains(fields, "mutation") && ghLabelMutations.MatchString(fields):
		return deny(famGitHub, "gh api graphql names labels by ID, so the guard cannot tell whether it changes the critical label; use gh pr edit --add-label")
	case (labels || issue) && named:
		return deny(famGitHub, "gh api %s %s %s", method, p, ghCritical)
	case method == "PUT" && labels || method == "PATCH" && issue:
		return deny(famGitHub, "gh api %s %s replaces every label, which can remove critical; add or remove one label instead", method, p)
	}

	return nil
}

// approvesAs ends the denial of an approval.
const approvesAs = "approves as the user, which counts as their review"

// aiAttribution matches an AI attribution line: a Co-Authored-By trailer
// that names an AI tool, or a "Generated with Claude" footer. The guard
// applies it to the text gh posts.
var aiAttribution = regexp.MustCompile(`(?i)(co-authored-by\s*:[^\n]*(claude|anthropic|codex|openai|copilot|gemini|cursor)|generated\s+with\s+\[?claude)`)

// ghPosts are the gh pr, issue, and discussion subcommands that post text
// with -t, -b, and -F (pkg/cmd/pr/create/create.go:393-395 at gh v2.107.0,
// and the same flags in edit, comment, review, and revert).
var ghPosts = []string{"create", "edit", "comment", "review", "revert"}

// maxBody bounds a file the guard reads for text gh posts; GitHub holds at
// most 65,536 characters in a body.
const maxBody = 1 << 20

// ghText blocks a gh command whose title or body holds an AI attribution
// line: -t, the body option, and the file option, which reads a file, or
// standard input when it is - (gh help: "Read body text from file (use
// "-" to read from standard input)").
func (c *checker) ghText(k *call, verb string, body, file [2]string) error {
	var text strings.Builder

	for _, opt := range [][2]string{{"-t", "--title"}, body} {
		for _, v := range optValues(k.args(), opt[0], opt[1]) {
			text.WriteString(v.s + "\n") // an unknown word's source, as a here-document in $( )
		}
	}

	for _, v := range optValues(k.args(), file[0], file[1]) {
		body, err := c.postedFile(k, v)
		if err != nil {
			return err
		}

		text.WriteString(body)
	}

	return attribution(verb, text.String())
}

// ghReleaseValues are the gh release create options whose value is the
// next word, and gh's -R (cli.github.com/manual/gh_release_create at gh
// 2.108.0). edit's are among them. Any other word that is not an option
// is an operand: the tag, then files to upload.
var ghReleaseValues = strings.Fields("--discussion-category -n --notes -F --notes-file --notes-start-tag --target -t --title -R --repo")

// ghReleaseMoves are the gh release edit options that move the tag or
// change which release users see as current, in either form, --draft or
// --draft=false (cli.github.com/manual/gh_release_edit at gh 2.108.0).
var ghReleaseMoves = []string{"--tag", "--target", "--draft", "--prerelease", "--latest"}

// ghRelease lets gh release create and edit post a title and notes, and
// blocks what changes what ships: a create without --verify-tag, which
// creates a missing tag, a create that uploads files, and an edit that
// sets one of ghReleaseMoves. pflag reads --verify-tag=v with
// strconv.ParseBool, and the last one wins.
func (c *checker) ghRelease(k *call, sub string) error {
	a := k.args()
	verified := false

	var ops []word

	for i := 0; i < len(a); i++ {
		w := a[i]
		name, v, _ := strings.Cut(w.s, "=")

		switch {
		case w.s == "--":
			ops = append(ops, a[i+1:]...)
			i = len(a)
		case !w.known:
			return deny(famGitHub, "cannot read %s in gh release %s; name it", w.s, sub)
		case sub == "edit" && slices.Contains(ghReleaseMoves, name):
			return deny(famGitHub, "gh release edit %s moves the tag or changes which release users see as current; ask the user to do it", name)
		case slices.Contains(ghReleaseValues, w.s):
			i++
		case name == "--verify-tag":
			b, err := strconv.ParseBool(v)
			verified = w.s == name || err == nil && b
		case !strings.HasPrefix(w.s, "-") || w.s == "-":
			ops = append(ops, w)
		}
	}

	// ops are release, create or edit, and the tag.
	switch {
	case sub == "create" && !verified:
		return deny(famGitHub, "gh release create without --verify-tag can create the tag; push the tag, then pass --verify-tag")
	case sub == "create" && len(ops) > 3:
		return deny(famGitHub, "gh release create uploads %s, which others download; ask the user to upload it", ops[3].s)
	}

	return c.ghText(k, "gh release "+sub, [2]string{"-n", "--notes"}, [2]string{"-F", "--notes-file"})
}

func attribution(verb, text string) error {
	if aiAttribution.MatchString(text) {
		return deny(famGitHub, "%s posts an AI attribution line, such as a Co-Authored-By trailer or a Generated with footer; remove it", verb)
	}

	return nil
}

// postedFile returns the text of a file gh posts: a regular file it can
// read, or the text a here-document or echo gives standard input for -.
// Any other blocks, since the guard cannot check it. A file the command
// writes is checked at its end, in bodyChanged.
func (c *checker) postedFile(k *call, w word) (string, error) {
	const unread = "cannot read the text gh posts from %s to check it for AI attribution; write it to a file in a command of its own and pass that"

	switch {
	case !w.known:
		return "", deny(famGitHub, unread, w.s)
	case w.s == "-" && k.input == "":
		return "", deny(famGitHub, unread, "standard input")
	case w.s == "-":
		return k.input, nil
	case c.isSecret(k.dir, w.s):
		return "", deny(famSecrets, "gh posts %s, a secret file, to GitHub; post a file that holds no secret", w.s)
	}

	p := abs(k.dir, w.s)
	if fi, err := os.Stat(p); p == "" || err != nil || !fi.Mode().IsRegular() || fi.Size() > maxBody {
		return "", deny(famGitHub, unread, w.s)
	}

	text, ok := readFile(p, maxBody)
	if !ok {
		return "", deny(famGitHub, unread, w.s)
	}

	c.posted = append(c.posted, posted{k: k, shown: w.s, path: p})

	return text, nil
}

// posted is a file gh posts, by the call k: as the command names it, and
// its path.
type posted struct {
	k           *call
	shown, path string
}

// bodyChanged blocks a gh command that posts a file when another part of
// the command may change it first, since the guard read the file as it
// was before the command ran: a program other than readOnly's, a word the
// guard cannot read as a program, or a redirect that writes the file or a
// file the guard cannot name.
func (c *checker) bodyChanged() error {
	for _, b := range c.posted {
		if slices.ContainsFunc(c.changers, func(k *call) bool { return k == nil || k != b.k }) ||
			slices.ContainsFunc(c.written, func(p string) bool { return p == "" || p == b.path || realPath(p) == realPath(b.path) }) {
			return deny(famGitHub, "the command can change %s before gh posts it, so the guard cannot check it for AI attribution; run gh in a command of its own", b.shown)
		}
	}

	return nil
}

// readOnly are the programs that neither write files nor run others, so a
// file the command posts is still the one the guard read.
var readOnly = strings.Fields("cat bat batcat head tail tac nl rev grep egrep fgrep jq gojq od hexdump strings diff colordiff " +
	"cut paste column fold fmt pr expand wc ls stat file echo printf true false test [ : pwd cd pushd popd basename dirname")

// gitReadOnly are the git subcommands that change no file but the index
// when they run with no global option and no --output.
var gitReadOnly = strings.Fields("status show log diff blame cat-file ls-files rev-parse")

// readsOnly reports whether k is one of readOnly's programs or a git
// command of gitReadOnly's.
func readsOnly(k *call) bool {
	a := k.args()
	if k.name() == "git" {
		return len(a) > 0 && slices.Contains(gitReadOnly, a[0].s) && !hasWord(a, "--output") && !hasPrefixWord(a, "--output=")
	}

	return slices.Contains(readOnly, k.name())
}

// optValues returns every value of an option: -x v, -xv, --long v, and
// --long=v (pflag, which gh uses).
func optValues(a []word, short, long string) []word {
	var out []word

	for i := 0; i < len(a); i++ {
		s := a[i].s

		switch {
		case s == "--":
			return out
		case (s == short || s == long) && i+1 < len(a):
			i++
			out = append(out, a[i])
		case strings.HasPrefix(s, long+"="):
			out = append(out, word{s: s[len(long)+1:], known: a[i].known})
		case strings.HasPrefix(s, short) && len(s) > len(short) && !strings.HasPrefix(s, "--"):
			out = append(out, word{s: s[len(short):], known: a[i].known})
		}
	}

	return out
}

// ghApprovals are the GraphQL mutations that can approve a pull request
// with event: APPROVE (docs.github.com/en/graphql/reference/mutations).
var ghApprovals = []string{"addPullRequestReview", "submitPullRequestReview"}

// approveEvent matches the APPROVE review event of the REST and GraphQL
// APIs as a value, in any case: event=approve, event: APPROVE, or a
// variable's value (docs.github.com/en/rest/pulls/reviews).
var approveEvent = regexp.MustCompile(`(?im)[=:]\s*"?approve"?\s*([,)}\]]|$)`)

// ghAPI blocks gh api calls that delete, merge, dispatch workflows, move
// a branch, approve, or change branch protection, rulesets, or the
// repository itself, and text that holds an AI attribution line. Reads,
// comments, and labels pass.
func (c *checker) ghAPI(k *call) error {
	method, path, fields, files, unknownQuery := ghAPIArgs(k.args())

	switch method {
	case "", "GET", "HEAD":
		return nil
	case "DELETE":
		return deny(famGitHub, "gh api -X DELETE deletes on GitHub; ask the user to do it")
	}

	if path == nil || !path.known {
		return deny(famGitHub, "cannot read the endpoint gh api %s writes to; name it", method)
	}

	p := apiPath(path.s)
	if p == "graphql" && unknownQuery {
		return deny(famGitHub, "cannot read the GraphQL query or fields gh api graphql sends; pass them inline or from a readable file")
	}

	if err := ghEndpoint(method, p, fields); err != nil {
		return err
	}

	for _, f := range files {
		text, err := c.postedFile(k, f)
		if err != nil {
			return err
		}

		fields += text + "\n" + jsonText(text)
	}

	// GraphQL and JSON strings take \u escapes, which spell any word.
	if strings.Contains(fields, `\u`) {
		fields += "\n" + unescaped.ReplaceAllStringFunc(fields, func(m string) string {
			r, _ := strconv.ParseUint(m[2:], 16, 32)

			return string(rune(r))
		})
	}

	if err := apiLabels(method, p, fields); err != nil {
		return err
	}

	// A review with event APPROVE, an approved workflow run of a fork's
	// pull request, and a reviewed deployment
	// (docs.github.com/en/rest/actions/workflow-runs).
	review := strings.Contains(p, "/reviews") || p == "graphql" && slices.ContainsFunc(ghApprovals, func(m string) bool { return strings.Contains(fields, m) })
	if review && approveEvent.MatchString(fields) || strings.HasSuffix(p, "/approve") || strings.HasSuffix(p, "/pending_deployments") {
		return deny(famGitHub, "gh api %s %s %s; ask the user to approve it", method, p, approvesAs)
	}

	if err := attribution("gh api", fields); err != nil {
		return err
	}

	return ghEndpoint(method, p, fields) // a mutation in an --input file
}

// unescaped matches a \u escape of GraphQL and JSON strings.
var unescaped = regexp.MustCompile(`\\u[0-9a-fA-F]{4}`)

// apiPath returns a gh api endpoint as a path from the API's root. gh
// takes a full URL as it is (pkg/cmd/api/http.go:19 at gh v2.107.0), and
// GitHub Enterprise Server serves REST under /api/v3/ and GraphQL at
// /api/graphql (internal/ghinstance/host.go:46-69).
func apiPath(s string) string {
	p, _, _ := strings.Cut(s, "?")
	if _, rest, ok := strings.Cut(p, "://"); ok {
		_, p, _ = strings.Cut(rest, "/")
	}

	p = strings.TrimPrefix(strings.Trim(p, "/"), "api/v3/")
	if p == "api/graphql" {
		p = "graphql"
	}

	return p
}

// jsonText returns the strings of a JSON body as key=value lines, so that
// the checks see them decoded, or "" when the body is not JSON.
func jsonText(body string) string {
	var v any
	// A duplicate name or invalid UTF-8 must not hide the body's strings.
	if json.Unmarshal([]byte(body), &v, jsontext.AllowDuplicateNames(true), jsontext.AllowInvalidUTF8(true)) != nil {
		return ""
	}

	var b strings.Builder

	var walk func(key string, v any)
	walk = func(key string, v any) {
		switch v := v.(type) {
		case map[string]any:
			for k, x := range v {
				walk(k, x)
			}
		case []any:
			for _, x := range v {
				walk(key, x)
			}
		case string:
			b.WriteString(key + "=" + v + "\n")
		}
	}
	walk("", v)

	return b.String()
}

// ghEndpoint blocks a gh api write that merges, dispatches, moves a
// branch, or changes the repository or its rules.
func ghEndpoint(method, p, fields string) error {
	segs := strings.Split(p, "/")

	if p == "graphql" && strings.Contains(fields, "mutation") {
		if i := slices.IndexFunc(ghMutations, func(m string) bool { return strings.Contains(fields, m) }); i >= 0 {
			p = "graphql " + ghMutations[i]
		}
	}

	if strings.HasSuffix(p, "/merge") || strings.HasSuffix(p, "/merges") || strings.Contains(p, "/protection") ||
		strings.Contains(p, "/rulesets") || strings.HasSuffix(p, "/dispatches") || strings.Contains(p, "/git/refs") ||
		strings.Contains(p+"/", "/contents/") || strings.Contains(p+"/", "/releases/") ||
		strings.Contains(p+"/", "/actions/secrets/") || strings.Contains(p+"/", "/actions/variables/") ||
		strings.Contains(p+"/", "/deployments/") || strings.Contains(p+"/", "/environments/") ||
		strings.HasSuffix(p, "/transfer") || strings.Contains(p+"/", "/keys/") || strings.Contains(p+"/", "/hooks/") ||
		len(segs) == 3 && segs[0] == "repos" && method == "PATCH" || strings.HasPrefix(p, "graphql ") {
		return deny(famGitHub, "gh api %s %s merges, dispatches, moves a branch, or changes the repository's rules, contents, releases, deployments, keys, hooks, or secrets; ask the user to do it", method, p)
	}

	return nil
}

// ghAPIArgs returns the HTTP method of a gh api call, its endpoint, the
// values of its fields, and the files it sends: -F's @file, and --input's
// file, - for standard input (pkg/cmd/api/fields.go:161 and
// pkg/cmd/api/api.go:649 at gh v2.107.0).
func ghAPIArgs(a []word) (method string, path *word, fields string, files []word, unknownQuery bool) {
	body := false

	for i := 0; i < len(a); i++ {
		s := a[i].s
		name, val, attached := strings.Cut(s, "=")

		// Walk clustered short flags (for example `-iF`, `-if`, `-iX`) so a boolean
		// short flag like `-i` (`--include`) cannot hide a value-taking flag after it.
		if !strings.HasPrefix(s, "--") && len(s) > 2 && s[0] == '-' {
			matched := false
			for j := 1; j < len(s); j++ {
				cand := "-" + s[j:j+1]
				if slices.Contains(ghAPIValues, cand) {
					name = cand
					rest := s[j+1:]
					if rest != "" {
						val, attached = strings.TrimPrefix(rest, "="), true
					} else {
						val, attached = "", false
					}
					matched = true
					break
				}
			}
			if !matched {
				name, val, attached = s[:2], s[2:], true
			}
		}

		if !slices.Contains(ghAPIValues, name) {
			if !strings.HasPrefix(s, "-") && s != "api" && path == nil {
				path = &a[i]
			}

			continue
		}

		known := a[i].known
		if !attached && i+1 < len(a) {
			i++
			val, known = a[i].s, a[i].known
		}

		fieldKey, v, hasEq := strings.Cut(val, "=")

		switch name {
		case "-X", "--method":
			method = strings.ToUpper(val)
		case "--input":
			body, files = true, append(files, word{s: val, known: known})
		case "-F", "--field":
			if f, ok := strings.CutPrefix(v, "@"); ok {
				files = append(files, word{s: f, known: known})
			}

			fallthrough
		case "-f", "--raw-field":
			if !known && (!hasEq || strings.EqualFold(fieldKey, "query")) {
				unknownQuery = true
			}
			body, fields = true, fields+val+"\n"
		}
	}

	// gh api sends POST when it has fields and no method (gh api --help).
	if method == "" && body {
		method = "POST"
	}

	return method, path, fields, files, unknownQuery
}
