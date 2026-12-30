import { posix } from "node:path";

import {
  boundaryPaths,
  getIdentifierName,
  isGlobalOrBareIdentifier,
  isShadowedIdentifier,
  onModuleNames,
  unwrapExpression,
  type AstNode,
  type RuleModule,
} from "../ast.ts";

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
  /** Report `new Date()`, which reads the clock. `new Date(iso)` reads what it is given. */
  readonly banNow?: boolean;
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

interface CharClass {
  readonly match: Matcher;
  readonly nextIdx: number;
  /** What in it the matcher cannot run. */
  readonly problem: string | undefined;
}

/** Reads `[a-z_]` the way `RegExp` does: in `[.-\w]` the `-` is a dash, because `\w` can't end a range. */
function parseCharClass(source: string, startIdx: number): CharClass {
  const negated = source[startIdx + 1] === "^";
  const checks: Matcher[] = [];
  let i = startIdx + (negated ? 2 : 1);
  let problem: string | undefined;

  const readAtom = (): { readonly ch: string; readonly isSet: boolean; readonly match: Matcher } => {
    const isEscaped = source[i] === "\\";
    if (isEscaped) problem ??= unsupportedEscape(source[i + 1]);
    const ch = source[isEscaped ? i + 1 : i] ?? "";
    i += isEscaped ? 2 : 1;
    return {
      ch,
      isSet: isEscaped && (ch === "d" || ch === "w" || ch === "s"),
      match: isEscaped ? escapeMatcher(ch) : (c) => c === ch,
    };
  };

  while (i < source.length && source[i] !== "]") {
    const from = readAtom();
    if (source[i] !== "-" || source[i + 1] === "]" || i + 1 >= source.length) {
      checks.push(from.match);
      continue;
    }
    i += 1;
    const to = readAtom();
    if (from.isSet || to.isSet) {
      checks.push(from.match, (c) => c === "-", to.match);
    } else {
      if (from.ch > to.ch) problem ??= `the reversed range \`${from.ch}-${to.ch}\``;
      checks.push((c) => c >= from.ch && c <= to.ch);
    }
  }
  if (i >= source.length) problem ??= "an unclosed `[`";

  return { match: (c) => checks.some((check) => check(c)) !== negated, nextIdx: i + 1, problem };
}

function compileLinearPattern(source: string): CompiledNfa {
  const states: NfaState[] = [];
  let pos = 0;

  const addState = (state: NfaState): number => states.push(state) - 1;

  const patch = (outs: NfaFragment["outs"], target: number): void => {
    for (const setOut of outs) setOut(target);
  };

  /** One state with one way out. */
  const step = (state: Exclude<NfaState, { kind: "accept" | "split" }>): NfaFragment => ({
    start: addState(state),
    outs: [
      (target) => {
        state.out = target;
      },
    ],
  });

  const emptyFrag = (): NfaFragment => {
    const split = { kind: "split" as const, out1: -1, out2: -1 };
    const setBoth = (target: number): void => {
      split.out1 = target;
      split.out2 = target;
    };
    return { start: addState(split), outs: [setBoth] };
  };

  const parseAtom = (): NfaFragment => {
    const ch = source[pos] ?? "";

    if (ch === "[") {
      const { match, nextIdx } = parseCharClass(source, pos);
      pos = nextIdx;
      return step({ kind: "char", match, out: -1 });
    }
    if (ch === "\\") {
      const match = escapeMatcher(source[pos + 1] ?? "");
      pos += 2;
      return step({ kind: "char", match, out: -1 });
    }

    pos += 1;
    if (ch === "(") {
      if (source.startsWith("?:", pos)) pos += 2;
      const inner = parseAlternation();
      // Past the `)`.
      pos += 1;
      return inner;
    }
    if (ch === "^") return step({ kind: "anchorStart", out: -1 });
    if (ch === "$") return step({ kind: "anchorEnd", out: -1 });
    return step({ kind: "char", match: ch === "." ? (c) => c !== "\n" : (c) => c === ch, out: -1 });
  };

  const parseQuantified = (): NfaFragment => {
    const atom = parseAtom();
    const quantifier = source[pos];
    if (quantifier !== "*" && quantifier !== "+" && quantifier !== "?") return atom;
    // A lazy `*?` matches the same texts.
    pos += source[pos + 1] === "?" ? 2 : 1;

    const split = { kind: "split" as const, out1: atom.start, out2: -1 };
    const start = addState(split);
    const setSkip = (target: number): void => {
      split.out2 = target;
    };
    if (quantifier === "?") return { start, outs: [...atom.outs, setSkip] };
    patch(atom.outs, start);
    return { start: quantifier === "*" ? start : atom.start, outs: [setSkip] };
  };

  const parseConcat = (): NfaFragment => {
    let whole: NfaFragment | undefined;
    while (pos < source.length && source[pos] !== "|" && source[pos] !== ")") {
      const next = parseQuantified();
      if (whole !== undefined) patch(whole.outs, next.start);
      whole = { start: whole?.start ?? next.start, outs: next.outs };
    }
    return whole ?? emptyFrag();
  };

  const parseAlternation = (): NfaFragment => {
    let left = parseConcat();
    while (source[pos] === "|") {
      pos += 1;
      const right = parseConcat();
      const start = addState({ kind: "split", out1: left.start, out2: right.start });
      left = { start, outs: [...left.outs, ...right.outs] };
    }
    return left;
  };

  const body = parseAlternation();
  patch(body.outs, addState({ kind: "accept" }));
  return { states, start: body.start };
}

function addClosure(nfa: CompiledNfa, target: Set<number>, stateId: number, index: number, inputLength: number): void {
  const state = nfa.states[stateId];
  if (state === undefined || target.has(stateId)) return;
  if (state.kind === "anchorStart" && index !== 0) return;
  if (state.kind === "anchorEnd" && index !== inputLength) return;
  target.add(stateId);
  if (state.kind === "split") {
    addClosure(nfa, target, state.out1, index, inputLength);
    addClosure(nfa, target, state.out2, index, inputLength);
  } else if (state.kind === "anchorStart" || state.kind === "anchorEnd") {
    addClosure(nfa, target, state.out, index, inputLength);
  }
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
      const { nextIdx, problem } = parseCharClass(source, i);
      if (problem !== undefined) return problem;
      i = nextIdx - 1;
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

const compiled = new Map<string, CompiledNfa>();

/** Every file asks for the same few patterns. */
function compiledPattern(source: string): CompiledNfa {
  const nfa = compiled.get(source) ?? compileLinearPattern(source);
  compiled.set(source, nfa);
  return nfa;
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

function matchesAny(paths: readonly string[], globs: readonly string[] | undefined): boolean {
  return globs?.some((glob) => paths.some((path) => posix.matchesGlob(path, glob.replace(/^\.\//, "")))) === true;
}

function policyMatchesFile(policy: ImportBoundaryPolicy, paths: readonly string[]): boolean {
  const inScope =
    policy.scopeFiles === undefined || policy.scopeFiles.length === 0 || matchesAny(paths, policy.scopeFiles);
  const excluded = matchesAny(paths, policy.scopeExcludeFiles) || matchesAny(paths, policy.excludeFiles);
  return inScope && !excluded && matchesAny(paths, policy.files);
}

export const importBoundaries: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Enforce additive architectural import boundaries across overlapping file sets (used by `domainPurity()`, `coreOnlyImports()`, and `boundaries()` without clobbering `eslint/no-restricted-imports`).",
    },
    messages: {
      now: "`{{text}}` reads the clock, so the same input gives another answer later. Take the time as an argument.",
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
                banNow: { type: "boolean" },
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

    const paths = boundaryPaths(context);
    const policies = allPolicies.filter((policy) => policyMatchesFile(policy, paths));
    if (policies.length === 0) return {};
    const activePatterns = policies.flatMap(({ patterns }) =>
      patterns.map(({ regex, message }) => ({ nfa: compiledPattern(regex), message })),
    );
    const bansNow = policies.some(({ banNow }) => banNow === true);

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

    /** `new Date()`, and `Date()`, which gives the same as text. */
    const checkNow = (node: AstNode): void => {
      if (!bansNow || (node.arguments ?? []).length > 0 || !isGlobalOrBareIdentifier(node.callee, "Date")) return;
      const isOwn = getIdentifierName(unwrapExpression(node.callee)) !== undefined;
      if (isOwn && isShadowedIdentifier(context, node, "Date")) return;
      context.report({ node, messageId: "now", data: { text: context.sourceCode.getText(node) } });
    };

    const visitor = onModuleNames(context, checkSpecifier);
    return {
      ...visitor,
      NewExpression: checkNow,
      CallExpression(node) {
        visitor["CallExpression"]?.(node);
        checkNow(node);
      },
    };
  },
};
