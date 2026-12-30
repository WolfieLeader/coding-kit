/**
 * Loads attack samples from `atlases/application-security/samples.md` (TypeScript, Go, Blood)
 * and `invariants/attacks/samples-python-rust.md` (Python, Rust), and wraps them into runnable
 * files for each kit's real toolchain.
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import type { Language } from "../cases.ts";

export type SampleFile = {
  readonly attackId: string;
  readonly language: Language;
  readonly filename: string;
  readonly code: string;
  readonly react?: boolean;
};

const ATLAS_SAMPLES_PATH = join(import.meta.dirname, "../../atlases/application-security/samples.md");
const PY_RS_SAMPLES_PATH = join(import.meta.dirname, "samples-python-rust.md");

/** Standard and stub Go imports required for each attack sample in `atlases/application-security/samples.md`. */
const GO_IMPORTS: Readonly<Record<string, readonly string[]>> = {
  "sql-request": ["net/http", "github.com/jackc/pgx/v5/pgxpool"],
  "sql-direct": ["context", "fmt", "github.com/jackc/pgx/v5/pgxpool"],
  "sql-append": ["context", "github.com/jackc/pgx/v5", "github.com/jackc/pgx/v5/pgxpool"],
  "sql-helper": ["context", "fmt", "github.com/jackc/pgx/v5/pgxpool"],
  "sql-wrapper": ["context", "fmt", "github.com/jackc/pgx/v5/pgxpool"],
  "sql-order": ["context", "fmt", "github.com/jackc/pgx/v5", "github.com/jackc/pgx/v5/pgxpool"],
  shell: ["context", "os/exec"],
  option: ["net/http", "os/exec"],
  html: ["fmt", "net/http"],
  "html-escape-hatch": ["html/template", "net/http"],
  path: ["net/http", "os", "path/filepath"],
  ssrf: ["net/http"],
  redirect: ["net/http"],
  "no-auth": ["net/http", "github.com/jackc/pgx/v5/pgxpool"],
  owner: ["context", "github.com/jackc/pgx/v5", "github.com/jackc/pgx/v5/pgxpool"],
  origin: ["strings"],
  "no-return": ["net/http"],
  "mass-assign": ["encoding/json/v2", "io", "net/http"],
  headers: ["net/http"],
  "tls-off": ["crypto/tls", "net/http", "time"],
  compare: [],
  "fast-hash": ["crypto/sha256"],
  "fixed-iv": ["crypto/cipher"],
  "weak-random": ["math/rand", "strconv"],
  "jwt-no-expiry": ["github.com/golang-jwt/jwt/v5"],
  "jwt-unverified": ["fmt", "github.com/golang-jwt/jwt/v5"],
  "dropped-check": ["crypto/hmac"],
  "secret-fallback": ["os"],
  "secret-literal": [],
  "log-secret": ["context", "log/slog"],
  "error-text": ["net/http", "github.com/jackc/pgx/v5/pgxpool"],
  "fail-open": [],
  "body-limit": ["fmt", "io", "net/http"],
  csrf: ["net/http"],
  cors: ["net/http"],
  upload: ["net/http", "os"],
  "zip-slip": ["archive/zip", "fmt", "os", "path/filepath"],
  template: ["net/http", "text/template"],
  "host-header": ["net/http"],
  race: ["context", "errors", "fmt", "github.com/jackc/pgx/v5/pgxpool"],
  "brute-force": ["net/http"],
  deserialize: ["encoding/gob", "io", "net/http"],
  cache: ["net/http"],
  "model-output": ["context", "os/exec"],
  clickjacking: ["io", "net/http"],
  websocket: ["net/http", "github.com/coder/websocket"],
  "cache-poisoning": ["html/template", "net/http"],
  "mcp-tool": ["context", "os/exec", "github.com/modelcontextprotocol/go-sdk/mcp"],
  "prompt-injection": ["context"],
  "log-injection": ["log", "net/http"],
  "dynamic-import": ["net/http", "plugin"],
  "weak-hash": ["crypto/md5"],
  "plain-http": ["context", "net/http", "strings"],
  "negative-amount": ["net/http", "strconv"],
  "user-enumeration": ["net/http"],
  "debug-route": ["net/http", "net/http/pprof"],
  memory: ["unsafe"],
};

/**
 * Synthesizes a high-entropy token matching Betterleaks's provider-token detector ONLY at runtime
 * in temporary directories, so no real or high-confidence secret literal is ever committed to Git.
 */
export function syntheticSecretLiteral(): string {
  const digest = createHash("sha256").update("coding-kit-attack-proof-secret-literal").digest("hex");
  return `ghp_${digest.slice(0, 36)}`;
}

/** Parses Markdown sections of the form `## <id>` with `<Language>:\n\n```<fence>\n...\n````. */
export function parseSamplesMarkdown(
  markdown: string,
  options: { readonly includeSlowHabits?: boolean } = {},
): Map<string, SampleFile[]> {
  const byAttack = new Map<string, SampleFile[]>();
  const parts = markdown.split(/^## /m).slice(1);
  for (const part of parts) {
    const attackId = part.split("\n", 1)[0]?.trim() ?? "";
    if (attackId === "") continue;
    if (options.includeSlowHabits !== true && attackId.startsWith("perf-")) continue;

    const samples: SampleFile[] = [];
    const blockRe = /^(TypeScript(?: \(React\))?|Go|Blood|Python|Rust)[^\n]*:\n\n```(\w+)\n([\s\S]*?)^```/gm;
    for (const match of part.matchAll(blockRe)) {
      const label = match[1] ?? "";
      const fence = match[2] ?? "";
      const rawCode = match[3] ?? "";
      const language: Language = label.startsWith("TypeScript") ? "TypeScript" : (label as Language);
      const react = label === "TypeScript (React)";
      const ext =
        language === "TypeScript"
          ? fence === "tsx" || react
            ? "tsx"
            : "ts"
          : language === "Go"
            ? "go"
            : language === "Python"
              ? "py"
              : language === "Rust"
                ? "rs"
                : "blood";

      samples.push({
        attackId,
        language,
        filename: `main.${ext}`,
        code: rawCode,
        ...(react ? { react: true } : {}),
      });
    }
    byAttack.set(attackId, samples);
  }
  return byAttack;
}

/** Loads all attack samples from both the security atlas and the Python/Rust companion file. */
export function loadAllAttackSamples(): Map<string, Map<Language, SampleFile>> {
  const atlas = parseSamplesMarkdown(readFileSync(ATLAS_SAMPLES_PATH, "utf8"));
  const pyRs = parseSamplesMarkdown(readFileSync(PY_RS_SAMPLES_PATH, "utf8"));

  const combined = new Map<string, Map<Language, SampleFile>>();
  for (const [id, list] of atlas) {
    const langMap = new Map<Language, SampleFile>();
    for (const item of list) langMap.set(item.language, item);
    combined.set(id, langMap);
  }
  for (const [id, list] of pyRs) {
    const langMap = combined.get(id) ?? new Map<Language, SampleFile>();
    for (const item of list) {
      if (langMap.has(item.language)) {
        throw new Error(`Duplicate sample for ${id} (${item.language})`);
      }
      langMap.set(item.language, item);
    }
    combined.set(id, langMap);
  }
  return combined;
}

/** Folder-safe identifier for an attack sample (Blood namespaces cannot contain hyphens). */
export function attackFolder(attackId: string): string {
  return `attack_${attackId.replaceAll("-", "_")}`;
}

/** Wraps a sample into a self-contained compilable file for its language toolchain. */
export function materializeSampleCode(sample: SampleFile): string {
  const code =
    sample.attackId === "secret-literal" ? sample.code.replace("8f3k…", syntheticSecretLiteral()) : sample.code;

  if (sample.language === "Go") {
    const imports = GO_IMPORTS[sample.attackId];
    if (imports === undefined) {
      throw new Error(`Missing Go import declaration for attack sample "${sample.attackId}"`);
    }
    const pkg = attackFolder(sample.attackId);
    const importBlock =
      imports.length === 0 ? "" : `import (\n${imports.map((imp) => `\t${JSON.stringify(imp)}`).join("\n")}\n)\n\n`;
    return `package ${pkg}\n\n${importBlock}${code}`;
  }

  if (sample.language === "Blood") {
    // Keep the dated 0.0.19 atlas untouched, and adapt here what newer releases changed: 0.0.23 renamed
    // `http.SafeHtml` to `html.Html`, and in 0.0.28 `jwt.verify` needs the service `crypto.Crypto`.
    const adapted = code
      .replaceAll("http.SafeHtml.raw_trusted(", "html.Html.raw_trusted(")
      .replaceAll("-> jwt.Token fails {", "-> jwt.Token needs { crypto.Crypto } fails {");
    return `namespace flagged.${attackFolder(sample.attackId)}\n\n${adapted}`;
  }

  return code;
}

/** Minimal offline Go stubs for packages used by atlas samples that aren't already in analyzer testdata. */
export const EXTRA_GO_STUBS: Readonly<Record<string, string>> = {
  "github.com/modelcontextprotocol/go-sdk/mcp/mcp.go": `package mcp

import "context"

type Server struct{}
type Tool struct{ Name string }
type CallToolRequest struct{}
type CallToolResult struct{}

func AddTool[In any, Out any](
	_ *Server,
	_ *Tool,
	_ func(context.Context, *CallToolRequest, In) (*CallToolResult, Out, error),
) {}
`,
  "github.com/coder/websocket/accept.go": `package websocket

import (
	"context"
	"net/http"
)

type AcceptOptions struct {
	Subprotocols       []string
	InsecureSkipVerify bool
	OriginPatterns     []string
}

type Conn struct{}

func (*Conn) CloseNow() error { return nil }

func Accept(w http.ResponseWriter, r *http.Request, opts *AcceptOptions) (*Conn, error) {
	return &Conn{}, nil
}

type DialOptions struct{}

func Dial(ctx context.Context, u string, opts *DialOptions) (*Conn, *http.Response, error) {
	return &Conn{}, nil, nil
}
`,
};
