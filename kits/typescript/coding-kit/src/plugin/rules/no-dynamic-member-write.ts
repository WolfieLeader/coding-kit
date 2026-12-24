import {
  findVariable,
  getIdentifierName,
  getMemberPropertyName,
  getStringValue,
  isAllowedRelativePath,
  isAstNode,
  resolveConstExpr,
  unwrapExpression,
  type AstNode,
  type RuleContext,
  type RuleModule,
} from "../ast.ts";
import { originOf } from "../origin.ts";

interface NoDynamicMemberWriteOptions {
  readonly allowPaths?: readonly string[];
}

/** `rows.reduce((table, row) => { table[row.id] = row; return table; }, {})`. */
function isReduceTable(param: AstNode | undefined, fn: AstNode | undefined): boolean {
  const call = fn?.parent;
  return (
    param !== undefined &&
    fn?.params?.[0] === param &&
    call?.type === "CallExpression" &&
    getMemberPropertyName(unwrapExpression(call.callee)) === "reduce" &&
    unwrapExpression(call.arguments?.[1])?.type === "ObjectExpression"
  );
}

/** A variable that holds `{}`, or is typed `Record<string, …>` or `{ [name: string]: … }`: a table, and no page element. */
function isTable(node: AstNode | null | undefined, context: RuleContext): boolean {
  const target = unwrapExpression(node);
  if (target?.type !== "Identifier") return false;
  const defined = findVariable(target, context)?.defs?.[0];
  if (isReduceTable(defined?.name, defined?.node)) return true;
  // A caller can pass an element for `el: Record<string, unknown>`.
  if (defined?.node?.type !== "VariableDeclarator") return false;
  if (resolveConstExpr(target, context)?.type === "ObjectExpression") return true;
  const type = defined.name?.typeAnnotation?.typeAnnotation;
  if (type?.type === "TSTypeReference") return getIdentifierName(type.typeName) === "Record";
  return type?.type === "TSTypeLiteral" && (type.members ?? []).some(({ type: kind }) => kind === "TSIndexSignature");
}

/** `/v1/logs?kind=${kind}`: with a character that no property name has, the key is never `innerHTML` or `__proto__`. */
function namesNoProperty(
  key: AstNode | null | undefined,
  context: RuleContext,
  known = new Map<AstNode, boolean>(),
): boolean {
  const target = resolveConstExpr(key, context);
  if (target === undefined) return false;
  const before = known.get(target);
  if (before !== undefined) return before;
  // `const key = key + "a"` leads back to itself.
  known.set(target, false);
  const { left, right, consequent, alternate } = target;
  const names = (part: AstNode | null | undefined): boolean => namesNoProperty(part, context, known);
  const texts = target.type === "TemplateLiteral" ? target.quasis?.map(({ value }) => value.cooked) : undefined;
  const answer =
    target.type === "ConditionalExpression" && isAstNode(consequent)
      ? names(consequent) && names(alternate)
      : target.type === "BinaryExpression" && target.operator === "+"
        ? names(left) || names(right)
        : (texts ?? [getStringValue(target)]).some((text) => /[^\w$]/.test(text ?? ""));
  known.set(target, answer);
  return answer;
}

/** `for (const [code] of Object.entries(text)) text[code] = …`, `Object.keys(text)` or `in text`: `text` has that key. */
function isOwnKey(key: AstNode | undefined, owner: AstNode | null | undefined, context: RuleContext): boolean {
  const defined = key?.type === "Identifier" ? findVariable(key, context)?.defs?.[0]?.node : undefined;
  const loop = defined?.parent?.parent;
  if (loop == null || owner == null || loop.left !== defined?.parent) return false;
  const { getText } = context.sourceCode;
  const name = getIdentifierName(key);
  const list = unwrapExpression(loop.right);
  if (loop.type === "ForInStatement") return list !== undefined && getText(list) === getText(owner);
  const isKeys = getIdentifierName(defined?.id) === name;
  const isEntries = defined?.id?.type === "ArrayPattern" && getIdentifierName(defined.id.elements?.[0]) === name;
  const of = getText(owner);
  const text = list === undefined ? "" : getText(list);
  return (isKeys && text === `Object.keys(${of})`) || (isEntries && text === `Object.entries(${of})`);
}

/** Text a caller can pick, for an element or an object of unknown kind. For a table, only text from a request. */
function isOpenKey(member: AstNode, context: RuleContext): boolean {
  const key = isAstNode(member.property) ? member.property : undefined;
  if (namesNoProperty(key, context) || isOwnKey(key, member.object, context)) return false;
  const origin = originOf(key, context);
  return origin === "request" || (origin === "text" && !isTable(member.object, context));
}

function collectWrittenMembers(rawTarget: AstNode | null | undefined): AstNode[] {
  const target = unwrapExpression(rawTarget);
  if (target === undefined) return [];
  if (target.type === "MemberExpression") return [target];
  if (target.type === "ArrayPattern") {
    return (target.elements ?? []).flatMap((el) => collectWrittenMembers(el));
  }
  if (target.type === "ObjectPattern") {
    return (target.properties ?? []).flatMap((prop) =>
      collectWrittenMembers(
        prop.type === "Property" ? (isAstNode(prop.value) ? prop.value : undefined) : prop.argument,
      ),
    );
  }
  if (target.type === "AssignmentPattern") {
    return collectWrittenMembers(target.left);
  }
  if (target.type === "RestElement") {
    return collectWrittenMembers(target.argument);
  }
  return [];
}

export const noDynamicMemberWrite: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Disallow computed dynamic property writes (`obj[key] = value`) in browser/UI modules so static DOM sink and prototype checks stay sound.",
    },
    messages: {
      dynamicWrite:
        "Avoid computed property assignment with a dynamic key, which can bypass prototype/DOM sink guards (`innerHTML`, `__proto__`). Use a literal property name, `Map`, or `Object.fromEntries`.",
    },
    schema: [
      {
        type: "object",
        properties: {
          allowPaths: {
            type: "array",
            items: { type: "string" },
          },
        },
        additionalProperties: false,
      },
    ],
  },
  create(context) {
    const options = (context.options?.[0] ?? {}) as NoDynamicMemberWriteOptions;
    const allowPaths = options.allowPaths ?? [];
    if (allowPaths.length > 0 && isAllowedRelativePath(context, allowPaths)) {
      return {};
    }

    const reportDynamicTargets = (target: AstNode | null | undefined): void => {
      for (const member of collectWrittenMembers(target)) {
        if (member.computed && isOpenKey(member, context)) {
          context.report({ node: member, messageId: "dynamicWrite" });
        }
      }
    };

    return {
      AssignmentExpression(node) {
        reportDynamicTargets(node.left);
      },
      UpdateExpression(node) {
        reportDynamicTargets(node.argument);
      },
      ForOfStatement(node) {
        reportDynamicTargets(node.left);
      },
      ForInStatement(node) {
        reportDynamicTargets(node.left);
      },
    };
  },
};
