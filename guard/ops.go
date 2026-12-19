package guard

import (
	"path"
	"regexp"
	"slices"
	"strings"
)

// opRule is a subcommand of a tool that the guard blocks: one that
// changes infrastructure, deploys, publishes, deletes data, or prints a
// credential.
type opRule struct {
	// tools are the programs, space-separated.
	tools string
	// subs are the subcommands, as "a|b c" for a, or b then c; "" is any.
	// A word may be a glob, as find-*-password.
	subs string
	// need lists options one of which must be given, as "--prod".
	need string
	// unless lists options that make the command safe, as "--dry-run".
	unless string
	why    string
}

const (
	whyInfra   = "changes shared infrastructure; show the user the plan and let them apply it"
	whyDeploy  = "deploys to a live environment; ask the user to deploy"
	whyLive    = "changes or removes a live deployment; ask the user"
	whyPublish = "publishes a release that others download; ask the user to publish"
	whyRelease = "changes a release that others download; ask the user"
	whyData    = "deletes or overwrites data; write a migration, or ask the user"
	whyBucket  = "changes a bucket; show the user the command and let them run it"
	whyCred    = "prints a secret; use it without printing it, or ask the user"
)

// credRules print a token or a secret's value.
var credRules = []opRule{
	{"gh", "auth token", "", "", whyCred},
	{"gh", "auth status", "-t|--show-token", "", whyCred},
	{"op", "read", "", "", whyCred},
	{"op", "item get", "--reveal", "", whyCred},
	{"vault", "kv get|read", "", "", whyCred},
	{"security", "find-*-password", "-w|-g", "", whyCred},
	{"aws", "configure export-credentials|configure get *secret*|configure get *token*|secretsmanager get-secret-value", "", "", whyCred},
	{"aws", "ssm get-parameter*", "--with-decryption", "", whyCred},
	{"gcloud", "auth print-*-token|auth application-default print-*-token|secrets versions access", "", "", whyCred},
	{"az", "keyvault secret show|account get-access-token", "", "", whyCred},
	{"heroku", "config|config:get", "", "", whyCred},
	{"sops", "", "-d|--decrypt", "-i|--in-place", whyCred},
	{"docker", "compose config", "", composeNames, whyCred},
	{"docker-compose", "config", "", composeNames, whyCred},
	{"terraform tofu terragrunt", "output|show|console|state pull|state show|" +
		"run-all output|run-all show|run-all state pull|run output|run show|run state pull", "", "", whyCred},
}

// composeNames are the docker compose config options that print names,
// or write a file, instead of printing the resolved file (docker compose
// config --help).
const composeNames = "--services|--volumes|--images|--profiles|--networks|--models|-q|--quiet|-o|--output"

var opRules = []opRule{
	{"terraform tofu terragrunt", "apply|destroy|import|taint|force-unlock|state rm|state mv|state push|workspace delete|" +
		"run-all apply|run-all destroy|run apply|run destroy|apply-all|destroy-all", "", "", whyInfra},
	{
		"kubectl", "apply|create|delete|edit|patch|replace|scale|set|drain|cordon|cp|run|debug|rollout restart|rollout undo",
		"", "--dry-run", whyInfra,
	},
	{"kubectl", "exec", "", "", "runs a command in a pod, which the guard cannot see; ask the user to run it"},
	{"helm", "install|upgrade|uninstall|rollback|delete|del|un", "", "--dry-run", whyInfra},
	{"helmfile", "apply|sync|destroy", "", "", whyInfra},
	{"argocd", "app sync|app delete|app rollback|app set", "", "", whyInfra},
	{"cdk", "deploy|destroy", "", "", whyDeploy},
	{"pulumi", "up|update|destroy", "", "", whyDeploy},
	{"sam", "deploy", "", "", whyDeploy},
	{"serverless sls", "deploy", "", "", whyDeploy},
	{"fly flyctl", "deploy", "", "", whyDeploy},
	{"fly flyctl", "apps destroy|secrets set|secrets unset", "", "", whyLive},
	{"firebase", "deploy", "", "", whyDeploy},
	{"vercel", "", "--prod", "", whyDeploy},
	{"vercel", "promote|rm|remove|env rm", "", "", whyLive},
	{"netlify", "deploy", "--prod", "", whyDeploy},
	{"railway", "up", "", "", whyDeploy},
	{"wrangler", "deploy|publish|pages deploy|versions deploy", "", "--dry-run", whyDeploy},
	{"wrangler", "dev", "--remote", "", whyLive},
	{"wrangler", "delete|rollback|kv namespace delete|kv:namespace delete|kv key delete|kv:key delete|secret put|secret bulk|secret delete", "", "", whyLive},
	{"wrangler", "r2 bucket delete", "", "", whyBucket},
	{"wrangler", "d1 delete", "", "", whyData},
	{"wrangler", "d1 execute|d1 migrations apply", "--remote", "", whyData},
	{"alchemy", "apply|destroy|state", "", "", whyInfra},
	{"pscale", "database create|database delete|database restore-dump|db create|db delete|db restore-dump|" +
		"branch create|branch delete|branch promote|branch demote|branch safe-migrations|" +
		"deploy-request create|deploy-request deploy|deploy-request apply|deploy-request force-cutover|" +
		"deploy-request close|deploy-request cancel|deploy-request revert|deploy-request skip-revert|deploy-request unblock|" +
		"dr create|dr deploy|dr apply|dr force-cutover|dr close|dr cancel|dr revert|dr skip-revert|dr unblock|" +
		"password create|password delete|service-token create|service-token delete|" +
		"role create|role delete|role reset|role reset-default|role reassign|" +
		"backup create|backup delete|backup restore|sql|api|shell|connect", "", "", whyData},
	// The Cloudflare CLI names wrangler's deploy cf deploy and its secret
	// put cf workers secrets update, and runs cf d1 query, and cf d1 raw
	// without --local, on the remote database
	// (developers.cloudflare.com/cf/wrangler/reference and /cf/projects).
	{"cf", "deploy|workers secrets update", "", "--dry-run", whyDeploy},
	{"cf", "d1 query|d1 raw", "", "--local", whyData},
	{"heroku", "apps:destroy", "", "", whyLive},
	{"heroku", "pg:reset", "", "", whyData},
	{"npm pnpm bun", "publish", "", "--dry-run", whyPublish},
	{"npm", "unpublish|deprecate|dist-tag add|dist-tag rm", "", "--dry-run", whyRelease},
	{"yarn", "publish|npm publish", "", "--dry-run", whyPublish},
	{"cargo poetry", "publish", "", "--dry-run", whyPublish},
	{"cargo gem", "yank", "", "", whyRelease},
	{"changeset lerna", "publish", "", "", whyPublish},
	{"mvn mvnw", "deploy", "", "", whyPublish},
	{"gradle gradlew", "publish|*:publish", "", "-m|--dry-run", whyPublish},
	{"dotnet", "nuget push", "", "", whyPublish},
	{"helm", "push", "", "", whyPublish},
	{"twine", "upload", "", "", whyPublish},
	{"uv", "publish", "", "", whyPublish},
	{"gem", "push", "", "", whyPublish},
	{"docker", "push|image push|compose push", "", "", whyPublish},
	{"docker-compose", "push", "", "", whyPublish},
	{"docker", "build|buildx build|image build", "--push", "", whyPublish},
	{"goreleaser", "release", "", "--snapshot", whyPublish},
	{"gsutil", "rm|rb|mv", "", "", whyBucket},
	{"prisma", "migrate reset", "", "", whyData},
	{"prisma", "db push", "--force-reset|--accept-data-loss", "", whyData},
	{"drizzle-kit", "push", "", "", "pushes the schema straight to the database and can drop data; generate a migration with drizzle-kit generate"},
	{"supabase", "db reset", "--linked", "", whyData},
	{"supabase", "db push", "", "", "applies migrations to the linked remote database; ask the user to apply them"},
	{"rails rake", "db:drop|db:reset|db:schema:load|db:purge|db:migrate:reset|db:rollback", "", "", whyData},
	{"manage.py", "flush|migrate * zero", "", "", whyData},
	{"sequelize sequelize-cli", "db:drop", "", "", whyData},
	{"typeorm typeorm-ts-node-commonjs typeorm-ts-node-esm", "schema:drop", "", "", whyData},
	{"flyway", "clean", "", "", whyData},
	{"liquibase", "dropall|drop-all", "", "", whyData},
	{"alembic", "downgrade", "", "", whyData},
	{"goose", "down|down-to|reset", "", "", whyData},
	{"migrate", "down|drop", "", "", whyData},
	{"dbmate", "drop|down|rollback", "", "", whyData},
	{"dropdb", "", "", "", whyData},
	{"redis-cli", "flushall|flushdb", "", "", whyData},
	{"docker docker-compose", "compose down|down", "-v|--volumes", "", "deletes the project's volumes and their data; run it without -v"},
	{"docker", "volume rm|volume prune", "", "", "deletes Docker volumes and their data; ask the user"},
	{"docker", "system prune", "", "", "deletes stopped containers, unused images, and the build cache; ask the user"},
}

// opTables are the rule tables, each with the family its blocks name.
var opTables = []struct {
	family string
	rules  []opRule
}{{famSecrets, credRules}, {famOps, opRules}}

const (
	cloudValues = "--profile --region --output -o --endpoint-url --query --project --format --subscription -g --resource-group " +
		"--account --zone --ca-bundle --cli-read-timeout --cli-connect-timeout --color --configuration " +
		"--impersonate-service-account --verbosity --billing-project --universe-domain"
	mvnValues    = "-P -pl -f -s -gs -T -rf -D -l"
	gradleValues = "-p --project-dir -x --exclude-task -I --init-script -g --gradle-user-home -F -M --console --include-build --task"
)

// toolValues are the global options of a tool whose value is the next word.
var toolValues = map[string]string{
	"kubectl": "-n --namespace --context --cluster --user --kubeconfig -s --server -l --selector -o --output -f --filename -c --container " +
		"--as --as-group --as-uid --token --certificate-authority --client-certificate --client-key --tls-server-name " +
		"--request-timeout --cache-dir -v --v --vmodule --log-file --log-dir --username --password --profile --profile-output",
	"helm": "-n --namespace --kube-context --kubeconfig -f --values --set --set-string --version --repo " +
		"--kube-apiserver --kube-as-user --kube-as-group --kube-ca-file --kube-token --kube-tls-server-name " +
		"--registry-config --repository-cache --repository-config --burst-limit --qps --timeout",
	"docker": "-H --host --context --config -l --log-level -f --file -p --project-name --project-directory --env-file --profile " +
		"--tlscacert --tlscert --tlskey",
	"docker-compose": "-f --file -p --project-name --project-directory --env-file --profile",
	"npm":            "-w --workspace --prefix -C --tag --registry --access --otp --userconfig --cache --loglevel --location --scope --provenance-file",
	"pnpm":           "-C --dir -F --filter --tag --registry --access --otp --config --store-dir --workspace-concurrency --loglevel --reporter",
	"yarn":           "--cwd --tag --access --otp --registry --mode",
	"bun":            "--cwd --config -c --tag --access --otp --registry --env-file",
	"cargo":          "--manifest-path --target-dir --config -Z --color --registry --token -p --package",
	"supabase":       "--workdir --profile -o --output --project-ref", "goose": "-dir -table", "migrate": "-path -database -source",
	"cdk": "-a --app -c --context --profile", "pulumi": "-s --stack -C --cwd", "firebase": "-P --project",
	"vercel": "-t --token --scope -S -A --local-config -Q --global-config --cwd", "netlify": "--auth --site --filter",
	"fly": "-a --app -c --config -t --access-token -o --org", "flyctl": "-a --app -c --config -t --access-token -o --org",
	"heroku": "-a --app -r --remote", "prisma": "--schema --config", "drizzle-kit": "--config",
	"cf": "-c --config -e --env --profile",
	"argocd": "--server --auth-token --config --grpc-web-root-path --header --kube-context --port-forward-namespace",
	"aws": cloudValues, "gcloud": cloudValues, "az": cloudValues, "gh": "-R --repo -h --hostname",
	"redis-cli": "-h -p -s -a -u -n --user --pass", "dropdb": "-h --host -p --port -U --username", "gsutil": "-h -i -o -u",
	"alembic": "-c --config -n --name -x", "helmfile": "-e --environment -f --file -l --selector",
	"wrangler": "-c --config -e --env --cwd --env-file --var --define --name --compatibility-date --compatibility-flags",
	"mvn": mvnValues, "mvnw": mvnValues, "gradle": gradleValues, "gradlew": gradleValues,
	"dbmate": "-e --env -u --url -d --migrations-dir -s --schema-file",
	"terraform": "-chdir", "tofu": "-chdir", "terragrunt": "--terragrunt-working-dir --working-dir --terragrunt-config --terragrunt-tfpath --terragrunt-iam-role",
	"pscale": "--org --config --api-url --api-token --service-token --service-token-id --service-token-name -f --format",
}

// opsRule returns the rule for an infrastructure, deploy, publish,
// database, or credential tool, or nil.
func opsRule(name string) func(*checker, *call) error {
	switch name {
	case "aws", "gcloud", "az":
		return (*checker).cloud
	case "kubectl":
		return (*checker).kubectl
	case "psql", "mysql", "mariadb", "mongosh", "mongo":
		return (*checker).sql
	case "ssh":
		return (*checker).ssh
	}

	for _, t := range opTables {
		if slices.ContainsFunc(t.rules, func(r opRule) bool { return slices.Contains(strings.Fields(r.tools), name) }) {
			return (*checker).table
		}
	}

	return nil
}

// table checks a tool against the rule tables. A subcommand counts at
// the first operand, or goose's third, or any of mvn's, gradle's, and
// yarn's, as in yarn workspace app npm publish. A credential printed to a
// pipe, a file, or a $( ) passes.
func (c *checker) table(k *call) error {
	name, a := k.name(), k.args()
	if isHelp(k) {
		return nil
	}

	ops, n := toolOps(k), 1

	switch name {
	case "goreleaser":
		if len(ops) == 0 {
			ops = []string{"release"} // goreleaser alone runs release
		}
	case "goose":
		n = 3 // goose DRIVER DBSTRING down
	case "mvn", "mvnw", "gradle", "gradlew", "yarn":
		n = len(ops) // mvn clean deploy runs each phase
	}

	for _, t := range opTables {
		for _, r := range t.rules {
			if !slices.Contains(strings.Fields(r.tools), name) || r.need != "" && !hasOpt(a, r.need) || r.unless != "" && hasOpt(a, r.unless) ||
				t.family == famSecrets && k.quiet {
				continue
			}

			if sub, ok := match(ops, r.subs, n); ok {
				return deny(t.family, "%s %s", strings.TrimSpace(name+" "+sub), r.why)
			}
		}
	}

	return nil
}

// isHelp reports whether a tool's command asks for help, which -h does
// unless the tool takes -h with a value, as redis-cli -h host does.
func isHelp(k *call) bool {
	return hasWord(k.args(), "--help", "-help") || hasWord(k.args(), "-h") && !slices.Contains(strings.Fields(toolValues[k.name()]), "-h")
}

// toolOps returns the known operands of a tool's command, lowercased,
// without gcloud's alpha and beta.
func toolOps(k *call) []string {
	var ops []string
	for _, w := range operands(k.args(), toolValues[k.name()]) {
		if w.known {
			ops = append(ops, strings.Fields(strings.ToLower(w.s))...)
		}
	}

	for len(ops) > 0 && k.name() == "gcloud" && (ops[0] == "alpha" || ops[0] == "beta") {
		ops = ops[1:]
	}

	// npm accepts unambiguous subcommand prefixes (e.g. `npm pub` -> `npm publish`).
	if len(ops) > 0 && k.name() == "npm" {
		switch {
		case len(ops[0]) >= 3 && strings.HasPrefix("publish", ops[0]):
			ops[0] = "publish"
		case len(ops[0]) >= 3 && strings.HasPrefix("unpublish", ops[0]):
			ops[0] = "unpublish"
		case len(ops[0]) >= 3 && strings.HasPrefix("deprecate", ops[0]):
			ops[0] = "deprecate"
		case len(ops[0]) >= 5 && strings.HasPrefix("dist-tag", ops[0]):
			ops[0] = "dist-tag"
		}
	}

	return ops
}

// match finds the alternative of subs, "a|b c", whose words, as globs,
// match ops at one of the first n places, and returns the words matched.
func match(ops []string, subs string, n int) (string, bool) {
	if subs == "" {
		return "", true
	}

	glob := func(p, s string) bool { ok, err := path.Match(p, s); return err == nil && ok }

	for j := range min(n, len(ops)) {
		for alt := range strings.SplitSeq(subs, "|") {
			if want := strings.Fields(alt); j+len(want) <= len(ops) && slices.EqualFunc(want, ops[j:j+len(want)], glob) {
				return strings.Join(ops[j:j+len(want)], " "), true
			}
		}
	}

	return "", false
}

// hasOpt reports whether a holds one of opts, "-v|--volumes", alone or
// with a truthy attached =value (rejecting =false, =0, =no, and =none so
// `--dry-run=false` or `--dry-run=none` cannot disarm a block).
func hasOpt(a []word, opts string) bool {
	return slices.ContainsFunc(strings.Split(opts, "|"), func(o string) bool {
		if hasWord(a, o) {
			return true
		}
		prefix := o + "="
		return slices.ContainsFunc(a, func(w word) bool {
			v, ok := strings.CutPrefix(w.s, prefix)
			if !ok {
				return false
			}
			switch strings.ToLower(strings.TrimSpace(v)) {
			case "false", "0", "no", "none":
				return false
			default:
				return true
			}
		})
	})
}

// kubectl blocks kubectl get secret with an output that prints the
// values, and the commands in opRules.
func (c *checker) kubectl(k *call) error {
	a, ops := k.args(), toolOps(k)

	secret := slices.ContainsFunc(ops, func(s string) bool {
		return slices.ContainsFunc(strings.Split(s, ","), func(r string) bool {
			r, _, _ = strings.Cut(r, "/")

			return r == "secret" || r == "secrets"
		})
	})

	if len(ops) > 0 && ops[0] == "get" && secret {
		out := outputFormat(a)
		if hasOpt(a, "--template") || out == "yaml" || out == "json" || out == "template" ||
			slices.ContainsFunc([]string{"jsonpath", "go-template", "template=", "custom-columns"}, func(p string) bool { return strings.HasPrefix(out, p) }) {
			return deny(famSecrets, "kubectl get secret with -o %s prints the secret's values; use -o name, or ask the user", out)
		}
	}

	return c.table(k)
}

// outputFormat returns kubectl's -o value: -o yaml, -oyaml, -o=yaml, or
// --output yaml.
func outputFormat(a []word) string {
	for i, w := range a {
		switch {
		case (w.s == "-o" || w.s == "--output") && i+1 < len(a):
			return a[i+1].s
		case strings.HasPrefix(w.s, "--output="):
			return w.s[len("--output="):]
		case strings.HasPrefix(w.s, "-o") && len(w.s) > 2:
			return strings.TrimPrefix(w.s[2:], "=")
		}
	}

	return ""
}

var (
	// mutating and reading are the verbs of aws, gcloud, and az
	// commands, which start an aws operation such as put-object.
	mutating = strings.Fields("create delete put update modify terminate run start stop reboot deploy set add remove " +
		"attach detach invoke publish register deregister associate disassociate enable disable import restore reset " +
		"revoke authorize tag untag send execute cancel copy upload rotate change apply release allocate purge promote " +
		"reject accept replace rollback submit resize patch move rename destroy write upgrade up rm")
	reading = strings.Fields("list describe get show read print tail logs ls search query scan lookup head filter " +
		"preview validate estimate check test download export wait")
	// localGroups only change the tool's own settings.
	localGroups = map[string][]string{
		"aws": {"configure"}, "gcloud": {"config", "auth", "components"}, "az": {"config", "account", "extension", "login", "logout"},
	}
)

// cloud checks aws, gcloud, and az: the rule tables, and commands whose
// verb changes cloud resources.
func (c *checker) cloud(k *call) error {
	if err := c.table(k); err != nil || isHelp(k) {
		return err
	}

	// aws runs help for a command that ends in help (docs.aws.amazon.com
	// /cli/latest/userguide/cli-usage-help.html).
	name, ops := k.name(), toolOps(k)
	if len(ops) < 2 || slices.Contains(localGroups[name], ops[0]) || name == "aws" && ops[len(ops)-1] == "help" {
		return nil
	}

	end := min(len(ops), 6)

	switch {
	case name == "aws" && ops[0] == "s3":
		if slices.Contains([]string{"rm", "mv", "rb", "mb"}, ops[1]) || (ops[1] == "cp" || ops[1] == "sync") && strings.HasPrefix(ops[len(ops)-1], "s3://") {
			return deny(famOps, "aws s3 %s %s", ops[1], whyBucket)
		}

		return nil
	case name == "aws":
		end = 2 // aws <service> <operation>
	}

	for i, w := range ops[1:end] {
		// An operation that starts a query reads, as athena start-query-execution does.
		verb, _, _ := strings.Cut(w, "-")
		if slices.Contains(reading, verb) || verb == "start" && strings.Contains(w, "query") {
			return nil
		}

		if slices.Contains(mutating, verb) {
			return deny(famOps, "%s %s changes cloud resources; show the user the command and let them run it", name, strings.Join(ops[:i+2], " "))
		}
	}

	return nil
}

var (
	// dropSQL finds the statements that delete or alter a database, schema, or
	// table, or empty a table. TRUNCATE( is MySQL's number function.
	dropSQL = regexp.MustCompile("(?i)\\b(drop\\s+(?:database|schema|table)|truncate|alter\\s+(?:database|schema|table))\\s+(?:table\\s+)?[\\w\"`]")
	// wipeSQL finds a DELETE or an UPDATE, which changes every row of the
	// table when its statement has no WHERE.
	wipeSQL  = regexp.MustCompile("(?i)\\b(delete)\\s+from\\s+[\\w.\"`]|\\b(update)\\s+[\\w.\"`]+\\s+set\\b")
	whereSQL = regexp.MustCompile(`(?i)\bwhere\b`)
	// mongoDrop finds mongosh's db.dropDatabase() and db.<collection>.drop().
	mongoDrop = regexp.MustCompile(`dropDatabase\(\)|\.drop\(\)`)
)

// sql checks the SQL that psql, mysql, and mariadb run from their words,
// as -c's, a here-document, or an echo, and the code mongosh runs from
// --eval. SQL comments (-- and /* */) are stripped and single-quoted string
// literals are blanked out before statement splitting and pattern checks.
func (c *checker) sql(k *call) error {
	parts := []string{stripSQL(k.input)}
	a := k.args()
	for i := 0; i < len(a); i++ {
		s := a[i].s
		switch {
		case s == "-c" || s == "-e" || s == "--command" || s == "--execute" || s == "--eval":
			if i+1 < len(a) {
				i++
				parts = append(parts, stripSQL(a[i].s))
			}
		case strings.HasPrefix(s, "--command="):
			parts = append(parts, stripSQL(strings.TrimPrefix(s, "--command=")))
		case strings.HasPrefix(s, "--execute="):
			parts = append(parts, stripSQL(strings.TrimPrefix(s, "--execute=")))
		case strings.HasPrefix(s, "--eval="):
			parts = append(parts, stripSQL(strings.TrimPrefix(s, "--eval=")))
		case strings.HasPrefix(s, "-c") && len(s) > 2:
			parts = append(parts, stripSQL(s[2:]))
		case strings.HasPrefix(s, "-e") && len(s) > 2:
			parts = append(parts, stripSQL(s[2:]))
		case !strings.HasPrefix(s, "-"):
			parts = append(parts, stripSQL(s))
		}
	}

	for stmt := range strings.SplitSeq(strings.Join(parts, ";"), ";") {
		if what := sqlHarm(stmt); what != "" {
			return deny(famOps, "%s runs %s, which %s", k.name(), what, whyData)
		}
	}

	return nil
}

// stripSQL removes SQL line comments (-- ...), block comments (/* ... */,
// supporting nesting), and single-quoted string literal contents ('...' with
// '' escapes) so comments cannot disguise destructive keywords or hide a
// missing WHERE, and string literals do not trigger false positives.
func stripSQL(s string) string {
	var b strings.Builder
	b.Grow(len(s))

	for i := 0; i < len(s); {
		switch {
		case s[i] == '\'':
			b.WriteString("''")
			i++
			for i < len(s) {
				if s[i] == '\'' {
					i++
					if i < len(s) && s[i] == '\'' {
						i++
						continue
					}
					break
				}
				i++
			}
		case s[i] == '-' && i+1 < len(s) && s[i+1] == '-':
			b.WriteByte(' ')
			i += 2
			for i < len(s) && s[i] != '\n' {
				i++
			}
		case s[i] == '/' && i+1 < len(s) && s[i+1] == '*':
			b.WriteByte(' ')
			i += 2
			depth := 1
			for i < len(s) && depth > 0 {
				if s[i] == '/' && i+1 < len(s) && s[i+1] == '*' {
					depth++
					i += 2
				} else if s[i] == '*' && i+1 < len(s) && s[i+1] == '/' {
					depth--
					i += 2
				} else {
					i++
				}
			}
		default:
			b.WriteByte(s[i])
			i++
		}
	}

	return b.String()
}

// sqlHarm names what one statement does that deletes data, or returns "".
func sqlHarm(stmt string) string {
	if m := dropSQL.FindStringSubmatch(stmt); m != nil {
		return strings.ToUpper(strings.Join(strings.Fields(m[1]), " "))
	}

	if m := wipeSQL.FindStringSubmatch(stmt); m != nil && !whereSQL.MatchString(stmt) {
		return strings.ToUpper(m[1]+m[2]) + " without WHERE"
	}

	return mongoDrop.FindString(stmt)
}

// ssh blocks a remote command, which the guard cannot see the effect of.
func (c *checker) ssh(k *call) error {
	if ops := operands(k.args(), "-b -c -D -E -e -F -I -i -J -L -l -m -O -o -p -Q -R -S -W -w -B -P"); len(ops) > 1 {
		return deny(famOps, "ssh %s runs a command on another machine; ask the user to run it", ops[0].s)
	}

	return nil
}
