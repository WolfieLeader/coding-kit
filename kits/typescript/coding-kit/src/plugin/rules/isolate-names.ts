import {
  enclosingFunction,
  findVariable,
  getStringValue,
  importedName,
  isAstNode,
  isModuleNamed,
  nameOf,
  resolveConstExpr,
  unwrapExpression,
  type AstNode,
  type RuleContext,
  type RuleModule,
} from "../ast.ts";

interface IsolateNamesOptions {
  /** The variables, fields and functions that hold a text someone typed: `customerName`. */
  readonly names?: readonly string[];
  /** The functions that put a text between isolating characters. */
  readonly isolators?: readonly string[];
  /** The modules that `isolators` come from: `core/bidi` for `../core/bidi.ts`. Without it, any function of that name counts. */
  readonly importFrom?: readonly string[];
}

/** Hebrew and Arabic letters. */
export const RTL = /[\u0590-\u06FF]/;
/** `\u2068` before a name and `\u2069` after it do what `<bdi>` does. */
const ISOLATE_START = /[\u2066-\u2068]$/;
const ISOLATE_END = /^\u2069/;

interface Bare {
  readonly name: string;
  readonly node: AstNode;
}

type IsIsolator = (callee: AstNode | undefined) => boolean;

/** `name` in `name`, `user.name`, `user.name.trim()`, `String(name)`, `name || "Guest"` and `isShort ? id : name`. */
function namesIn(raw: unknown, isIsolator: IsIsolator, isolators: ReadonlySet<string>): readonly Bare[] {
  const node = isAstNode(raw) ? unwrapExpression(raw) : undefined;
  const inside = (part: unknown): readonly Bare[] => namesIn(part, isIsolator, isolators);
  const own = (name: string | undefined): readonly Bare[] =>
    name === undefined || node === undefined ? [] : [{ name, node }];
  switch (node?.type) {
    case "Identifier":
    case "MemberExpression":
      return own(nameOf(node));
    case "LogicalExpression":
      return [...(node.operator === "&&" ? [] : inside(node.left)), ...inside(node.right)];
    case "ConditionalExpression":
      return [...inside(node.consequent), ...inside(node.alternate)];
    case "CallExpression": {
      const callee = unwrapExpression(node.callee);
      const name = nameOf(callee);
      if (isIsolator(callee)) return [];
      // Another function by the name of an isolator may give the text back as it was.
      const passesOn = name === "String" || isolators.has(name ?? "");
      const given = callee?.type === "MemberExpression" ? callee.object : passesOn && node.arguments?.[0];
      return [...own(name), ...inside(given)];
    }
    default:
      return [];
  }
}

/** `LABELS.open.name` of a `const LABELS = { … }` at the top of the file: a text of the program itself. */
function isFixedText(node: AstNode, context: RuleContext): boolean {
  let root = unwrapExpression(node);
  if (root?.type !== "MemberExpression") return false;
  while (root?.type === "MemberExpression") root = unwrapExpression(root.object);
  const table = root === undefined ? undefined : findVariable(root, context)?.defs?.[0]?.node;
  const isTable = resolveConstExpr(root, context)?.type === "ObjectExpression";
  return isTable && enclosingFunction(table) === undefined;
}

/** The text of a JSX child: `שלום` and `{"שלום "}`. */
function childText(child: AstNode): string {
  const text = child.type === "JSXExpressionContainer" ? getStringValue(child.expression) : child.value;
  return typeof text === "string" ? text : "";
}

export const isolateNames: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Isolate names that people typed inside Hebrew or Arabic text, with `<bdi>` or an isolating helper, so their digits and punctuation stay in order.",
    },
    messages: {
      bare: 'Someone typed `{{name}}`, and it stands bare in right-to-left text, so "24/7 Books" can read as "Books 24/7". Put it in `<bdi>`, or in a template between `\\u2068` and `\\u2069`.',
    },
    schema: [
      {
        type: "object",
        properties: {
          names: { type: "array", items: { type: "string", minLength: 1 } },
          isolators: { type: "array", items: { type: "string", minLength: 1 } },
          importFrom: { type: "array", items: { type: "string", minLength: 1 } },
        },
        additionalProperties: false,
      },
    ],
  },
  create(context) {
    const options = (context.options?.[0] ?? {}) as IsolateNamesOptions;
    const names = new Set(options.names);
    const isolators = new Set(options.isolators);
    if (names.size === 0) return {};

    const isIsolator: IsIsolator = (callee) => {
      if (!isolators.has(nameOf(callee) ?? "")) return false;
      if (options.importFrom === undefined) return true;
      const source = importedName(callee, context)?.from;
      return source !== undefined && options.importFrom.some((wanted) => isModuleNamed(source, wanted));
    };

    const check = (expression: AstNode | null | undefined): void => {
      for (const { name, node } of namesIn(expression, isIsolator, isolators)) {
        if (names.has(name) && !isFixedText(node, context)) {
          context.report({ node, messageId: "bare", data: { name } });
        }
      }
    };

    const checkChildren = (node: AstNode): void => {
      const children = node.children ?? [];
      if (!children.some((child) => RTL.test(childText(child)))) return;
      for (const child of children) if (child.type === "JSXExpressionContainer") check(child.expression);
    };

    return {
      JSXElement: checkChildren,
      JSXFragment: checkChildren,
      TemplateLiteral(node) {
        if (node.parent?.type === "TaggedTemplateExpression") return;
        const texts = (node.quasis ?? []).map(({ value }) => value.cooked ?? value.raw);
        if (!texts.some((text) => RTL.test(text))) return;
        for (const [at, expression] of (node.expressions ?? []).entries()) {
          const isIsolated = ISOLATE_START.test(texts[at] ?? "") && ISOLATE_END.test(texts[at + 1] ?? "");
          if (!isIsolated) check(expression);
        }
      },
    };
  },
};
