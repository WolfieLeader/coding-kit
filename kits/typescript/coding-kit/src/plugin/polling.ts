import {
  bindingOf,
  FUNCTION_TYPES,
  findVariable,
  getBlockStatements,
  getIdentifierName,
  getMemberPropertyName,
  importedName,
  isAstNode,
  someNode,
  unwrapExpression,
  walkAst,
  type AstNode,
  type RuleContext,
} from "./ast.ts";

// A pause between two looks at a condition ends when the condition holds. A loop that looks at nothing but the clock,
// its own counter or a table's row is a fixed wait. Go's testclock draws the same line, and invariants/test-clock.md
// holds the cases that both must agree on.

const LOOP_TYPES = new Set(["DoWhileStatement", "ForInStatement", "ForOfStatement", "ForStatement", "WhileStatement"]);
const CLOCKS = new Set(["Date", "performance"]);
/** They take from the list that the loop empties. */
const TAKES = new Set(["pop", "shift", "splice"]);

/** A loop, or the function that an interval calls each time. */
type Loop = AstNode & { readonly update?: AstNode | null; readonly left?: AstNode | null };

function isInside(node: AstNode, outer: AstNode): boolean {
  return node.range[0] >= outer.range[0] && node.range[1] <= outer.range[1];
}

/** `queue` in `queue.length` and in `queue.at(0).id`. */
function root(node: AstNode | null | undefined): AstNode | undefined {
  let current = unwrapExpression(node);
  while (current?.type === "MemberExpression" || current?.type === "CallExpression")
    current = unwrapExpression(current.type === "CallExpression" ? current.callee : current.object);
  return current;
}

/** The names that the loop itself moves on: the row of a `for…of`, and what a `for`'s last part changes. */
function ownNames(loop: Loop): ReadonlySet<string> {
  const names = new Set<string>();
  for (const part of [loop.left, loop.update]) {
    walkAst(part, (node) => {
      const name = getIdentifierName(node);
      if (name !== undefined) names.add(name);
    });
  }
  return names;
}

/** Whether the loop takes from this list: `queue.pop()`. */
function empties(loop: Loop, list: string): boolean {
  let found = false;
  walkAst(loop, (node) => {
    const callee = node.type === "CallExpression" ? unwrapExpression(node.callee) : undefined;
    found ||=
      callee?.type === "MemberExpression" &&
      TAKES.has(getMemberPropertyName(callee) ?? "") &&
      getIdentifierName(root(callee)) === list;
    return !found;
  });
  return found;
}

/** Whether `expression` can have another value after a pause, for a reason other than the clock or the loop's own count. */
function canChange(expression: AstNode, loop: Loop, context: RuleContext, seen = new Set<unknown>()): boolean {
  const own = ownNames(loop);
  const counts = (node: AstNode | null | undefined): boolean => {
    const value = unwrapExpression(node);
    if (value?.type === "BinaryExpression") return counts(value.left) || counts(value.right);
    const name = getIdentifierName(root(value));
    return name !== undefined && (own.has(name) || CLOCKS.has(name));
  };
  const variableChanges = (node: AstNode): boolean => {
    const variable = findVariable(node, context);
    if (variable === undefined || seen.has(variable)) return false;
    seen.add(variable);
    return variable.references.some((reference) => {
      if (reference.isWrite?.() !== true) return false;
      if (!isInside(reference.identifier, loop)) return reference.init !== true;
      let write: AstNode | null | undefined = reference.identifier;
      while (write != null && write.type !== "VariableDeclarator" && write.type !== "AssignmentExpression")
        write = write === loop ? undefined : write.parent;
      const value = write?.type === "VariableDeclarator" ? write.init : write?.right;
      return isAstNode(value) && canChange(value, loop, context, seen);
    });
  };

  let found = false;
  walkAst(expression, (node) => {
    if (found || FUNCTION_TYPES.has(node.type)) return false;
    if (node.type === "BinaryExpression") return !counts(node);
    // `yield* isReady` runs that effect again.
    if (node.type === "YieldExpression" && unwrapExpression(node.argument)?.type === "Identifier") {
      found = true;
      return false;
    }
    if (node.type === "Identifier") {
      found = !own.has(getIdentifierName(node) ?? "") && variableChanges(node);
      return false;
    }
    if (node.type !== "CallExpression" && node.type !== "MemberExpression") return undefined;
    const name = getIdentifierName(root(node));
    const callee = node.type === "CallExpression" ? unwrapExpression(node.callee) : undefined;
    const takes = callee?.type === "MemberExpression" && TAKES.has(getMemberPropertyName(callee) ?? "");
    found = !counts(node) && !takes && !(callee === undefined && name !== undefined && empties(loop, name));
    return false;
  });
  return found;
}

/** Whether a statement before `inner` goes round again for an answer that can change: `if (res.status === 429) continue;`. */
function isPastRetry(inner: AstNode, block: AstNode, loop: Loop, context: RuleContext): boolean {
  const before = getBlockStatements(block);
  return before.slice(0, Math.max(0, before.indexOf(inner))).some(({ type, test, consequent }) => {
    if (type !== "IfStatement" || !isAstNode(test) || !isAstNode(consequent)) return false;
    const last = getBlockStatements(consequent).at(-1) ?? consequent;
    const isLeft = last.type === "ContinueStatement" || last.type === "ThrowStatement";
    return (
      isLeft && someNode([consequent], (node) => node.type === "ContinueStatement") && canChange(test, loop, context)
    );
  });
}

/** Whether `exit`, a way out of the loop, is taken because something changed: `if (await ready()) return;`. */
function isAnswer(exit: AstNode, loop: Loop, context: RuleContext): boolean {
  let isConditional = false;
  let inner = exit;
  for (let node = exit.parent; node != null && inner !== loop; inner = node, node = node.parent) {
    // A failure ends the loop: that is not what it waits for.
    if (node.type === "CatchClause") return false;
    if (node.type === "TryStatement" && node.block === inner && !isConditional) return true;
    if (!isConditional && isPastRetry(inner, node, loop, context)) return true;
    const test =
      node.type === "SwitchStatement" ? node.discriminant : node.type === "LogicalExpression" ? node.left : node.test;
    if (!isAstNode(test) || test === inner || node === loop || node.type === "SwitchCase") continue;
    if (canChange(test, loop, context)) return true;
    isConditional = true;
  }
  return false;
}

/** Whether one of the exits that `isExit` accepts, outside the functions inside the loop, is taken for a change. */
export function endsOnChange(loop: Loop, isExit: (node: AstNode) => boolean, context: RuleContext): boolean {
  let found = false;
  walkAst(loop, (node) => {
    if (found || (node !== loop && FUNCTION_TYPES.has(node.type))) return false;
    found = isExit(node) && isAnswer(node, loop, context);
    return undefined;
  });
  return found;
}

/** A `return`, or a `break` that ends `loop`: one with its label, or one in no inner loop or `switch`. */
function leaves(node: AstNode, loop: AstNode): boolean {
  if (node.type === "ReturnStatement") return true;
  if (node.type !== "BreakStatement") return false;
  if (isAstNode(node.label)) {
    let labeled = loop.parent;
    while (labeled?.type === "LabeledStatement") {
      if (getIdentifierName(labeled.label) === getIdentifierName(node.label)) return true;
      labeled = labeled.parent;
    }
    return false;
  }
  let around = node.parent;
  while (around != null && !LOOP_TYPES.has(around.type) && around.type !== "SwitchStatement") around = around.parent;
  return around === loop;
}

function polls(loop: Loop, context: RuleContext): boolean {
  return (
    (isAstNode(loop.test) && canChange(loop.test, loop, context)) ||
    endsOnChange(loop, (node) => leaves(node, loop), context)
  );
}

/** The executor of `new Promise((resolve) => setTimeout(resolve, 10))` runs in place, so it is part of the loop around it. */
export function isExecutor(fn: AstNode): boolean {
  return fn.parent?.type === "NewExpression" && getIdentifierName(unwrapExpression(fn.parent.callee)) === "Promise";
}

/** The same for `yield* Effect.promise(() => Bun.sleep(10))`, which a generator waits for. */
function runsInPlace(fn: AstNode, context: RuleContext): boolean {
  if (isExecutor(fn)) return true;
  const made = fn.parent?.type === "CallExpression" ? importedName(fn.parent.callee, context) : undefined;
  return made?.from === "effect" && /^Effect\.(?:promise|tryPromise)$/.test(made.name);
}

/** Whether `fn` calls itself once `pause` is over: `return remove(dir, tries - 1)`. */
function goesAgain(fn: AstNode, pause: AstNode): boolean {
  const name = getIdentifierName(bindingOf(fn));
  let found = false;
  walkAst(fn, (node) => {
    found ||=
      name !== undefined &&
      node.type === "CallExpression" &&
      node.range[0] > pause.range[0] &&
      getIdentifierName(unwrapExpression(node.callee)) === name;
    return !found;
  });
  return found;
}

/**
 * Whether this pause is in a function that calls itself again until something changes, which is a loop by another name.
 * In a `catch`, that is until nothing fails.
 */
function pausesRetry(pause: AstNode, context: RuleContext): boolean {
  let body: AstNode | undefined;
  let isCaught = false;
  for (let node = pause.parent; node != null; node = node.parent) {
    isCaught ||= body === undefined && node.type === "CatchClause";
    if (!FUNCTION_TYPES.has(node.type) || runsInPlace(node, context)) continue;
    body ??= node;
    if (bindingOf(node) === undefined) continue;
    return (
      goesAgain(node, pause) && (isCaught || endsOnChange(body, ({ type }) => type === "ReturnStatement", context))
    );
  }
  return false;
}

/** Whether this pause is in a loop that ends when the thing it looks at happens. */
export function pausesPolling(pause: AstNode, context: RuleContext): boolean {
  for (let node = pause.parent; node != null; node = node.parent) {
    if (FUNCTION_TYPES.has(node.type) && !runsInPlace(node, context)) break;
    if (LOOP_TYPES.has(node.type) && polls(node, context)) return true;
  }
  return pausesRetry(pause, context);
}
