import { posix } from "node:path";

import { getIdentifierName, getStringValue, unwrapExpression, type AstNode, type RuleModule } from "../ast.ts";

export interface ImportBoundaryPattern {
  readonly regex: string;
  readonly message: string;
}

export interface ImportBoundaryPolicy {
  readonly files: readonly string[];
  readonly excludeFiles?: readonly string[];
  readonly scopeFiles?: readonly string[];
  readonly scopeExcludeFiles?: readonly string[];
  readonly patterns: readonly ImportBoundaryPattern[];
}

interface ImportBoundariesOptions {
  readonly policies?: readonly ImportBoundaryPolicy[];
}

// ---------------------------------------------------------------------------
// Linear-time Thompson NFA matcher (zero `new RegExp()`, mathematically immune
// to ReDoS / catastrophic backtracking, passes `coding-kit/no-dynamic-regexp`).
// ---------------------------------------------------------------------------

type Matcher = (ch: string) => boolean;

type NfaState =
  | { readonly kind: "char"; readonly match: Matcher; out: number }
  | { readonly kind: "anchorStart"; out: number }
  | { readonly kind: "anchorEnd"; out: number }
  | { readonly kind: "split"; out1: number; out2: number }
  | { readonly kind: "accept" };

interface NfaFragment {
  readonly start: number;
  readonly outs: readonly ((target: number) => void)[];
}

interface CompiledNfa {
  readonly states: readonly NfaState[];
  readonly start: number;
}

function escapeMatcher(ch: string): Matcher {
  if (ch === "d") return (c) => c >= "0" && c <= "9";
  if (ch === "w") return (c) => (c >= "a" && c <= "z") || (c >= "A" && c <= "Z") || (c >= "0" && c <= "9") || c === "_";
  if (ch === "s") return (c) => c === " " || c === "\t" || c === "\n" || c === "\r";
  return (c) => c === ch;
}

function parseCharClass(source: string, startIdx: number): { readonly match: Matcher; readonly nextIdx: number } {
  let i = startIdx + 1;
  const negated = source[i] === "^";
  if (negated) i += 1;
  const checks: Matcher[] = [];

  while (i < source.length && source[i] !== "]") {
    let ch = source[i] ?? "";
    if (ch === "\\" && i + 1 < source.length) {
      const esc = source[i + 1] ?? "";
      i += 2;
      if (esc === "d" || esc === "w" || esc === "s") {
        checks.push(escapeMatcher(esc));
        continue;
      }
      ch = esc;
    } else {
      i += 1;
    }

    if (source[i] === "-" && i + 1 < source.length && source[i + 1] !== "]") {
      i += 1;
      let endCh = source[i] ?? "";
      if (endCh === "\\" && i + 1 < source.length) {
        endCh = source[i + 1] ?? "";
        i += 2;
      } else {
        i += 1;
      }
      const lo = ch;
      const hi = endCh;
      checks.push((c) => c >= lo && c <= hi);
    } else {
      const lit = ch;
      checks.push((c) => c === lit);
    }
  }

  const nextIdx = i < source.length && source[i] === "]" ? i + 1 : i;
  const match: Matcher = (c) => {
    const hit = checks.some((fn) => fn(c));
    return negated ? !hit : hit;
  };
  return { match, nextIdx };
}

function compileLinearPattern(source: string): CompiledNfa {
  const states: NfaState[] = [];
  let pos = 0;

  const addState = (state: NfaState): number => {
    states.push(state);
    return states.length - 1;
  };

  const patch = (outs: readonly ((target: number) => void)[], target: number): void => {
    for (const fn of outs) fn(target);
  };

  const emptyFrag = (): NfaFragment => {
    const s = addState({ kind: "split", out1: -1, out2: -1 });
    const st = states[s];
    return {
      start: s,
      outs: [
        (t) => {
          if (st?.kind === "split") {
            st.out1 = t;
            st.out2 = t;
          }
        },
      ],
    };
  };

  const parseAtom = (): NfaFragment | undefined => {
    if (pos >= source.length) return undefined;
    const ch = source[pos] ?? "";
    if (ch === "|" || ch === ")") return undefined;

    if (ch === "(") {
      pos += 1;
      if (source[pos] === "?" && source[pos + 1] === ":") {
        pos += 2;
      }
      const inner = parseAlternation();
      if (source[pos] === ")") pos += 1;
      return inner;
    }

    if (ch === "^") {
      pos += 1;
      const s = addState({ kind: "anchorStart", out: -1 });
      const st = states[s];
      return {
        start: s,
        outs: [
          (t) => {
            if (st?.kind === "anchorStart") st.out = t;
          },
        ],
      };
    }

    if (ch === "$") {
      pos += 1;
      const s = addState({ kind: "anchorEnd", out: -1 });
      const st = states[s];
      return {
        start: s,
        outs: [
          (t) => {
            if (st?.kind === "anchorEnd") st.out = t;
          },
        ],
      };
    }

    if (ch === "[") {
      const cls = parseCharClass(source, pos);
      pos = cls.nextIdx;
      const s = addState({ kind: "char", match: cls.match, out: -1 });
      const st = states[s];
      return {
        start: s,
        outs: [
          (t) => {
            if (st?.kind === "char") st.out = t;
          },
        ],
      };
    }

    let match: Matcher;
    if (ch === ".") {
      pos += 1;
      match = (c) => c !== "\n";
    } else if (ch === "\\" && pos + 1 < source.length) {
      match = escapeMatcher(source[pos + 1] ?? "");
      pos += 2;
    } else {
      pos += 1;
      match = (c) => c === ch;
    }

    const s = addState({ kind: "char", match, out: -1 });
    const st = states[s];
    return {
      start: s,
      outs: [
        (t) => {
          if (st?.kind === "char") st.out = t;
        },
      ],
    };
  };

  const parseQuantified = (): NfaFragment | undefined => {
    const atom = parseAtom();
    if (atom === undefined) return undefined;
    const q = source[pos];
    if (q !== "*" && q !== "+" && q !== "?") return atom;
    pos += 1;
    if (source[pos] === "?") pos += 1;

    if (q === "?") {
      const s = addState({ kind: "split", out1: atom.start, out2: -1 });
      const st = states[s];
      return {
        start: s,
        outs: [
          ...atom.outs,
          (t) => {
            if (st?.kind === "split") st.out2 = t;
          },
        ],
      };
    }

    if (q === "*") {
      const s = addState({ kind: "split", out1: atom.start, out2: -1 });
      const st = states[s];
      patch(atom.outs, s);
      return {
        start: s,
        outs: [
          (t) => {
            if (st?.kind === "split") st.out2 = t;
          },
        ],
      };
    }

    const s = addState({ kind: "split", out1: atom.start, out2: -1 });
    const st = states[s];
    patch(atom.outs, s);
    return {
      start: atom.start,
      outs: [
        (t) => {
          if (st?.kind === "split") st.out2 = t;
        },
      ],
    };
  };

  const parseConcat = (): NfaFragment => {
    let acc: NfaFragment | undefined;
    while (pos < source.length && source[pos] !== "|" && source[pos] !== ")") {
      const next = parseQuantified();
      if (next === undefined) break;
      if (acc === undefined) {
        acc = next;
      } else {
        patch(acc.outs, next.start);
        acc = { start: acc.start, outs: next.outs };
      }
    }
    return acc ?? emptyFrag();
  };

  const parseAlternation = (): NfaFragment => {
    let left = parseConcat();
    while (source[pos] === "|") {
      pos += 1;
      const right = parseConcat();
      const s = addState({ kind: "split", out1: left.start, out2: right.start });
      left = { start: s, outs: [...left.outs, ...right.outs] };
    }
    return left;
  };

  const body = parseAlternation();
  const accept = addState({ kind: "accept" });
  patch(body.outs, accept);
  return { states, start: body.start };
}

function addClosure(nfa: CompiledNfa, target: Set<number>, stateId: number, index: number, inputLength: number): void {
  if (stateId < 0 || target.has(stateId)) return;
  const state = nfa.states[stateId];
  if (state === undefined) return;
  if (state.kind === "split") {
    target.add(stateId);
    addClosure(nfa, target, state.out1, index, inputLength);
    addClosure(nfa, target, state.out2, index, inputLength);
    return;
  }
  if (state.kind === "anchorStart") {
    if (index === 0) {
      target.add(stateId);
      addClosure(nfa, target, state.out, index, inputLength);
    }
    return;
  }
  if (state.kind === "anchorEnd") {
    if (index === inputLength) {
      target.add(stateId);
      addClosure(nfa, target, state.out, index, inputLength);
    }
    return;
  }
  target.add(stateId);
}

function isAccepting(nfa: CompiledNfa, states: ReadonlySet<number>): boolean {
  for (const id of states) {
    if (nfa.states[id]?.kind === "accept") return true;
  }
  return false;
}

const ESCAPE_LETTER_OR_DIGIT = /[a-z0-9]/i;

/** An escape the matcher reads as written: `\d`, `\w`, `\s`, or a symbol such as `\.` or `\/`. */
function unsupportedEscape(esc: string | undefined): string | undefined {
  if (esc === undefined) return "a trailing `\\`";
  return ESCAPE_LETTER_OR_DIGIT.test(esc) && esc !== "d" && esc !== "w" && esc !== "s" ? `\`\\${esc}\`` : undefined;
}

/**
 * What in `source` the linear matcher cannot run, or undefined when it can. It reads literals, `.`, `[...]`,
 * `\d`, `\w`, `\s`, escaped symbols, `(...)`, `(?:...)`, `|`, `^`, `$` and `*`, `+`, `?` (lazy too); anything else
 * it would take as literal text, so the pattern would silently never match.
 */
export function unsupportedPatternSyntax(source: string): string | undefined {
  let depth = 0;
  let canRepeat = false;
  for (let i = 0; i < source.length; i += 1) {
    const ch = source[i];
    if (ch === "\\") {
      const problem = unsupportedEscape(source[i + 1]);
      if (problem !== undefined) return problem;
      i += 1;
      canRepeat = true;
    } else if (ch === "[") {
      let j = i + 1;
      while (j < source.length && source[j] !== "]") {
        if (source[j] === "\\") {
          const problem = unsupportedEscape(source[j + 1]);
          if (problem !== undefined) return problem;
          j += 1;
        }
        j += 1;
      }
      if (j >= source.length) return "an unclosed `[`";
      i = j;
      canRepeat = true;
    } else if (ch === "(") {
      if (source[i + 1] === "?") {
        if (source[i + 2] !== ":") return `\`(?${source[i + 2] ?? ""}\``;
        i += 2;
      }
      depth += 1;
      canRepeat = false;
    } else if (ch === ")") {
      if (depth === 0) return "an unmatched `)`";
      depth -= 1;
      canRepeat = true;
    } else if (ch === "*" || ch === "+" || ch === "?") {
      if (!canRepeat) return `a \`${ch}\` with nothing to repeat`;
      if (source[i + 1] === "?") i += 1;
      canRepeat = false;
    } else if (ch === "{" || ch === "}") {
      return "a `{n,m}` count";
    } else {
      canRepeat = ch !== "|" && ch !== "^" && ch !== "$";
    }
  }
  return depth === 0 ? undefined : "an unclosed `(`";
}

export function testLinearPattern(pattern: string, input: string): boolean {
  return runCompiledNfa(compileLinearPattern(pattern), input);
}

function runCompiledNfa(nfa: CompiledNfa, input: string): boolean {
  const len = input.length;
  let current = new Set<number>();
  addClosure(nfa, current, nfa.start, 0, len);
  if (isAccepting(nfa, current)) return true;

  for (let i = 0; i < len; i += 1) {
    const ch = input[i] ?? "";
    const next = new Set<number>();
    for (const id of current) {
      const state = nfa.states[id];
      if (state?.kind === "char" && state.match(ch)) {
        addClosure(nfa, next, state.out, i + 1, len);
      }
    }
    // Allow unanchored matches starting at position i + 1.
    addClosure(nfa, next, nfa.start, i + 1, len);
    if (isAccepting(nfa, next)) return true;
    current = next;
  }
  return false;
}

// ---------------------------------------------------------------------------
// Path matching & AST rule
// ---------------------------------------------------------------------------

function normalizePosix(value: string): string {
  return value.replaceAll("\\", "/");
}

function toRelativePosixPath(filename: string, cwd: string | undefined): string {
  const normFile = normalizePosix(filename);
  if (cwd !== undefined && cwd.length > 0) {
    const normCwd = normalizePosix(cwd).replace(/(?<!\/)\/+$/, "");
    if (normFile.startsWith(`${normCwd}/`)) {
      return normFile.slice(normCwd.length + 1);
    }
  }
  return normFile.replace(/^\.\//, "");
}

function matchesGlobList(relPath: string, globs: readonly string[]): boolean {
  const stripped = relPath.startsWith("/") ? relPath.slice(1) : relPath;
  for (const glob of globs) {
    if (posix.matchesGlob(relPath, glob) || posix.matchesGlob(stripped, glob)) {
      return true;
    }
  }
  return false;
}

function policyMatchesFile(policy: ImportBoundaryPolicy, relPath: string): boolean {
  if (policy.scopeFiles !== undefined && policy.scopeFiles.length > 0) {
    if (!matchesGlobList(relPath, policy.scopeFiles)) return false;
    if (policy.scopeExcludeFiles !== undefined && matchesGlobList(relPath, policy.scopeExcludeFiles)) {
      return false;
    }
  }
  if (!matchesGlobList(relPath, policy.files)) return false;
  if (policy.excludeFiles !== undefined && matchesGlobList(relPath, policy.excludeFiles)) {
    return false;
  }
  return true;
}

export const importBoundaries: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Enforce additive architectural import boundaries across overlapping file sets (used by `domainPurity()`, `coreOnlyImports()`, and `boundaries()` without clobbering `eslint/no-restricted-imports`).",
    },
    messages: {
      restricted: "Import `{{specifier}}` is disallowed here: {{message}}",
    },
    schema: [
      {
        type: "object",
        properties: {
          policies: {
            type: "array",
            items: {
              type: "object",
              properties: {
                files: { type: "array", items: { type: "string" } },
                excludeFiles: { type: "array", items: { type: "string" } },
                scopeFiles: { type: "array", items: { type: "string" } },
                scopeExcludeFiles: { type: "array", items: { type: "string" } },
                patterns: {
                  type: "array",
                  items: {
                    type: "object",
                    properties: {
                      regex: { type: "string" },
                      message: { type: "string" },
                    },
                    required: ["regex", "message"],
                    additionalProperties: false,
                  },
                },
              },
              required: ["files", "patterns"],
              additionalProperties: false,
            },
          },
        },
        additionalProperties: false,
      },
    ],
  },
  create(context) {
    const opts = (context.options?.[0] ?? {}) as ImportBoundariesOptions;
    const allPolicies = opts.policies ?? [];
    if (allPolicies.length === 0) return {};

    const relPath = toRelativePosixPath(context.filename ?? "", context.cwd);
    const activePatterns: { readonly nfa: CompiledNfa; readonly message: string }[] = [];
    for (const policy of allPolicies) {
      if (policyMatchesFile(policy, relPath)) {
        for (const p of policy.patterns) {
          activePatterns.push({ nfa: compileLinearPattern(p.regex), message: p.message });
        }
      }
    }
    if (activePatterns.length === 0) return {};

    const checkSpecifier = (node: AstNode, specifier: string | undefined): void => {
      if (specifier === undefined) return;
      for (const pattern of activePatterns) {
        if (runCompiledNfa(pattern.nfa, specifier)) {
          context.report({
            node,
            messageId: "restricted",
            data: { specifier, message: pattern.message },
          });
          return;
        }
      }
    };

    return {
      ImportDeclaration(node) {
        checkSpecifier(node, getStringValue(node.source));
      },
      ExportNamedDeclaration(node) {
        if (node.source !== null && node.source !== undefined) {
          checkSpecifier(node, getStringValue(node.source));
        }
      },
      ExportAllDeclaration(node) {
        checkSpecifier(node, getStringValue(node.source));
      },
      ImportExpression(node) {
        checkSpecifier(node, getStringValue(node.source));
      },
      CallExpression(node) {
        if (getIdentifierName(unwrapExpression(node.callee)) !== "require") return;
        const firstArg = node.arguments?.[0];
        if (firstArg !== undefined) {
          checkSpecifier(node, getStringValue(firstArg));
        }
      },
    };
  },
};
