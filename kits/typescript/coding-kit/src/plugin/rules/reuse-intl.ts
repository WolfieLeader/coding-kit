import {
  enclosingFunction,
  findVariable,
  getMemberPropertyName,
  getPropertyName,
  isAllowedRelativePath,
  isGlobalOrBareIdentifier,
  unwrapExpression,
  walkAst,
  type AstNode,
  type RuleContext,
  type RuleModule,
} from "../ast.ts";

interface ReuseIntlOptions {
  /** The files that make a formatter for each locale or time zone they are asked for, and keep it. */
  readonly formatterModules?: readonly string[];
}

const FORMATTERS = new Set(["DateTimeFormat", "NumberFormat", "Segmenter"]);
/** Each call makes a new `Intl` formatter and drops it. */
const INLINE = new Set(["toLocaleDateString", "toLocaleString", "toLocaleTimeString"]);

/** `NumberFormat` in `Intl.NumberFormat`, and in a name that `const { NumberFormat: Numbers } = Intl` gives it. */
function intlMember(raw: AstNode | null | undefined, context: RuleContext): string | undefined {
  const callee = unwrapExpression(raw);
  if (callee?.type === "MemberExpression") {
    return isGlobalOrBareIdentifier(callee.object, "Intl") ? getMemberPropertyName(callee) : undefined;
  }
  const made = callee === undefined ? undefined : findVariable(callee, context)?.defs?.[0];
  const isTaken = made?.node?.id?.type === "ObjectPattern" && isGlobalOrBareIdentifier(made.node.init, "Intl");
  return isTaken ? getPropertyName(made.name?.parent?.key) : undefined;
}

/** Whether what a formatter is made with differs per call: `new Intl.NumberFormat(locale)`. */
function dependsOnCall(node: AstNode, context: RuleContext): boolean {
  let depends = false;
  for (const argument of node.arguments ?? []) {
    walkAst(argument, (part) => {
      if (part.type !== "Identifier") return !depends;
      const { parent } = part;
      const isLabel =
        parent?.computed !== true &&
        ((parent?.type === "MemberExpression" && parent.property === part) ||
          (parent?.type === "Property" && parent.shorthand !== true && parent.key === part));
      if (isLabel) return !depends;
      const { name } = findVariable(part, context)?.defs?.[0] ?? {};
      depends ||= enclosingFunction(name) !== undefined;
      return !depends;
    });
  }
  return depends;
}

export const reuseIntl: RuleModule = {
  meta: {
    type: "suggestion",
    docs: {
      description:
        "Reuse `Intl` formatters: refuse `new Intl.DateTimeFormat()`, `NumberFormat` and `Segmenter` inside a function, and inline `toLocaleString()`.",
    },
    messages: {
      construct:
        "This makes a new `Intl.{{name}}` on every call, which takes far longer than using one. Make it once at the top of the file, or keep one per locale in a module that `formatterModules` names.",
      inline:
        "`.{{name}}()` makes a new `Intl` formatter for every value. Use one `Intl` formatter from the top of a file: `const price = new Intl.NumberFormat(…)`, and then `price.format(total)`.",
    },
    schema: [
      {
        type: "object",
        properties: { formatterModules: { type: "array", items: { type: "string", minLength: 1 } } },
        additionalProperties: false,
      },
    ],
  },
  create(context) {
    const { formatterModules = [] } = (context.options?.[0] ?? {}) as ReuseIntlOptions;
    let keepsFormatters: boolean | undefined;

    const checkConstruction = (node: AstNode): void => {
      const name = intlMember(node.callee, context);
      if (name === undefined || !FORMATTERS.has(name) || enclosingFunction(node) === undefined) return;
      keepsFormatters ??= formatterModules.length > 0 && isAllowedRelativePath(context, formatterModules);
      if (keepsFormatters && dependsOnCall(node, context)) return;
      context.report({ node, messageId: "construct", data: { name } });
    };

    return {
      NewExpression: checkConstruction,
      CallExpression(node) {
        checkConstruction(node);
        const name = getMemberPropertyName(unwrapExpression(node.callee)) ?? "";
        if (INLINE.has(name)) context.report({ node, messageId: "inline", data: { name } });
      },
    };
  },
};
