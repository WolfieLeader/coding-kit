import {
  findVariable,
  getIdentifierName,
  getMemberPropertyName,
  getPropertyName,
  isAstNode,
  isTransparentWrapper,
  resolveConstExpr,
  unwrapExpression,
  type AstNode,
  type RuleContext,
  type RuleModule,
} from "../ast.ts";

interface NoInlineStylesOptions {
  readonly allowCustomProperties?: boolean;
  readonly allowKeys?: readonly string[];
}

function isStylePassthrough(node: AstNode): boolean {
  if (getIdentifierName(node) === "style") return true;
  if (node.type === "MemberExpression" && getMemberPropertyName(node) === "style") return true;
  return false;
}

/** What writes to an object after it is made: `vars.width = 1` and `Object.assign(vars, position)`. */
const WRITING_PARENTS = new Set(["CallExpression", "MemberExpression"]);

/** `isOn ? vars : other` and `fallback ?? vars` may be `vars`. What a choice only asks for goes no further. */
function mayBe(choice: AstNode, value: AstNode): boolean {
  if (choice.type === "ConditionalExpression") return choice.test !== value;
  return choice.type === "LogicalExpression" && (choice.operator !== "&&" || choice.right === value);
}

/** What a value is given to, past any cast or choice: the member access in `(vars as any)[key] = 1`. */
function givenTo(value: AstNode): AstNode | undefined {
  let from = value;
  let { parent } = value;
  while (isAstNode(parent) && (isTransparentWrapper(parent) || mayBe(parent, from))) {
    from = parent;
    ({ parent } = parent);
  }
  return parent ?? undefined;
}

/** The name that a value gets: `ref` in `const ref = vars as Style` and in `ref = vars`. */
function nameGiven(value: AstNode): AstNode | undefined {
  const holder = givenTo(value);
  if (holder?.type === "VariableDeclarator") return holder.id ?? undefined;
  return holder?.type === "AssignmentExpression" && isAstNode(holder.left) ? holder.left : undefined;
}

/** Whether something writes to the object that `name` holds, by this name or by another that it gets. */
function isWritten(name: AstNode | undefined, context: RuleContext, seen = new Set<unknown>()): boolean {
  const variable = name === undefined ? undefined : findVariable(name, context);
  if (variable === undefined || seen.has(variable)) return false;
  seen.add(variable);
  return variable.references.some(
    ({ identifier }) =>
      WRITING_PARENTS.has(givenTo(identifier)?.type ?? "") || isWritten(nameGiven(identifier), context, seen),
  );
}

/** `const vars = { "--gap": gap }`: nothing but custom properties, and nothing else gets in later. */
function holdsOnlyCustomProperties(node: AstNode, context: RuleContext): boolean {
  const value = resolveConstExpr(node, context);
  if (value === node || value?.type !== "ObjectExpression" || isWritten(nameGiven(value), context)) return false;
  return (value.properties ?? []).every(
    (prop) => prop.type === "Property" && getPropertyName(prop.key, Boolean(prop.computed))?.startsWith("--") === true,
  );
}

function inspectStyleExpr(
  rawNode: AstNode | null | undefined,
  allowCustomProps: boolean,
  allowKeys: ReadonlySet<string>,
  context: RuleContext,
  report: (node: AstNode, messageId: string, data?: Record<string, string>) => void,
): void {
  const node = unwrapExpression(rawNode);
  if (node === undefined) return;
  if (node.type === "Literal" && node.value === null) return;
  if (getIdentifierName(node) === "undefined") return;
  if (isStylePassthrough(node)) return;

  if (node.type === "JSXExpressionContainer") {
    inspectStyleExpr(node.expression, allowCustomProps, allowKeys, context, report);
    return;
  }

  if (node.type === "ConditionalExpression") {
    if (isAstNode(node.consequent)) inspectStyleExpr(node.consequent, allowCustomProps, allowKeys, context, report);
    inspectStyleExpr(node.alternate, allowCustomProps, allowKeys, context, report);
    return;
  }

  if (node.type === "LogicalExpression") {
    if (node.operator === "&&") {
      inspectStyleExpr(node.right, allowCustomProps, allowKeys, context, report);
    } else {
      inspectStyleExpr(node.left, allowCustomProps, allowKeys, context, report);
      inspectStyleExpr(node.right, allowCustomProps, allowKeys, context, report);
    }
    return;
  }

  if (node.type === "ObjectExpression") {
    for (const prop of node.properties ?? []) {
      if (prop.type === "SpreadElement") {
        inspectStyleExpr(prop.argument, allowCustomProps, allowKeys, context, report);
        continue;
      }
      if (prop.type !== "Property") continue;
      const key = getPropertyName(prop.key, Boolean(prop.computed));
      if (key === undefined) {
        report(prop, "dynamicStyle");
        continue;
      }
      if (allowCustomProps && key.startsWith("--")) continue;
      if (allowKeys.has(key)) continue;
      report(prop, "inlineStyle", { key });
    }
    return;
  }

  if (allowCustomProps && holdsOnlyCustomProperties(node, context)) return;
  report(node, "dynamicStyle");
}

export const noInlineStyles: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Disallow non-custom-property inline JSX `style` keys so styling stays in design-system classes and CSS custom properties (`--*`).",
    },
    messages: {
      inlineStyle:
        "Avoid inline JSX style property `{{key}}`; use design-system classes or pass a CSS custom property (`--*`).",
      dynamicStyle:
        "Avoid opaque dynamic `style` objects that hide inline CSS properties; pass literal `--*` CSS custom properties, in place or in a `const` of this file, or forward the component's `style` prop.",
    },
    schema: [
      {
        type: "object",
        properties: {
          allowCustomProperties: { type: "boolean" },
          allowKeys: { type: "array", items: { type: "string" } },
        },
        additionalProperties: false,
      },
    ],
  },
  create(context) {
    const options = (context.options?.[0] ?? {}) as NoInlineStylesOptions;
    const allowCustomProps = options.allowCustomProperties !== false;
    const allowKeys = new Set<string>(options.allowKeys ?? []);

    return {
      JSXAttribute(node) {
        const attrName =
          isAstNode(node.name) &&
          (node.name.type === "JSXIdentifier" || node.name.type === "Identifier") &&
          typeof node.name.name === "string"
            ? node.name.name
            : undefined;
        if (attrName !== "style") return;
        const val = isAstNode(node.value) ? node.value : undefined;
        inspectStyleExpr(val, allowCustomProps, allowKeys, context, (target, messageId, data) => {
          if (data !== undefined) {
            context.report({ node: target, messageId, data });
          } else {
            context.report({ node: target, messageId });
          }
        });
      },
    };
  },
};
