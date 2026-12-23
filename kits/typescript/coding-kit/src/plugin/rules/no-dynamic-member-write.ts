import {
  findVariable,
  getIdentifierName,
  getMemberPropertyName,
  isAllowedRelativePath,
  isAstNode,
  isStaticString,
  unwrapExpression,
  type AstNode,
  type RuleContext,
  type RuleModule,
  type ScopeVariable,
} from "../ast.ts";

interface NoDynamicMemberWriteOptions {
  readonly allowPaths?: readonly string[];
}

function isStaticKey(node: AstNode | null | undefined): boolean {
  const target = unwrapExpression(node);
  if (target === undefined) return false;
  if (target.type === "Literal") {
    return typeof target.value === "string" || typeof target.value === "number";
  }
  return isStaticString(target);
}

const NUMERIC_OPERATORS = new Set(["-", "*", "/", "%", "**", "|", "&", "^", "<<", ">>", ">>>"]);
const NUMERIC_METHODS = new Set(["indexOf", "lastIndexOf", "findIndex", "findLastIndex", "charCodeAt"]);
/** Methods whose callback gets the index second. `forEach` is not one: a Map's passes the key. */
const INDEX_CALLBACK_METHODS = new Set(["map", "flatMap", "filter", "find", "findIndex", "some", "every"]);
/** Other collections pass the key there too, so the name must say it is an index. */
const INDEX_NAME = /^(?:[ijn]|idx|index|\w+(?:Idx|Index))$/;

function isNumberTyped(binding: AstNode | undefined): boolean {
  return binding?.typeAnnotation?.typeAnnotation?.type === "TSNumberKeyword";
}

/** The `index` of `list.map((item, index) => ...)`. */
function isIndexParameter(binding: AstNode | undefined): boolean {
  const callback = binding?.parent;
  if (callback?.type !== "ArrowFunctionExpression" && callback?.type !== "FunctionExpression") return false;
  const call = callback.parent;
  return (
    callback.params?.[1] === binding &&
    INDEX_NAME.test(getIdentifierName(binding) ?? "") &&
    call?.type === "CallExpression" &&
    call.arguments?.[0] === callback &&
    INDEX_CALLBACK_METHODS.has(getMemberPropertyName(unwrapExpression(call.callee)) ?? "")
  );
}

/** True when a variable starts as a number and every write keeps it one. */
function holdsNumber(variable: ScopeVariable, context: RuleContext, seen: Map<ScopeVariable, boolean>): boolean {
  // A write such as `i = i + step` asks about `i` again: the other writes decide.
  const known = seen.get(variable);
  if (known !== undefined) return known;
  seen.set(variable, true);
  const def = variable.defs?.[0];
  const declared =
    def?.node?.type === "VariableDeclarator"
      ? def.node.id?.type === "Identifier" && isNumericKey(def.node.init, context, seen)
      : isNumberTyped(def?.name) || isIndexParameter(def?.name);
  const result =
    declared &&
    variable.defs?.length === 1 &&
    variable.references.every((reference) => {
      if (reference.init === true || reference.isWrite?.() !== true) return true;
      const write = reference.identifier.parent;
      if (write?.type === "UpdateExpression") return true;
      if (write?.type !== "AssignmentExpression" || write.left !== reference.identifier) return false;
      return NUMERIC_OPERATORS.has(write.operator?.slice(0, -1) ?? "") || isNumericKey(write.right, context, seen);
    });
  seen.set(variable, result);
  return result;
}

/** True for a key that is a number, or text that starts or ends with one: neither names a DOM sink or `__proto__`. */
function isNumericKey(
  node: AstNode | null | undefined,
  context: RuleContext,
  seen: Map<ScopeVariable, boolean> = new Map(),
): boolean {
  const target = unwrapExpression(node);
  switch (target?.type) {
    case "Literal":
      return typeof target.value === "number";
    case "UpdateExpression":
      return true;
    case "UnaryExpression":
      return target.operator === "-" || target.operator === "+" || target.operator === "~";
    case "BinaryExpression":
      return target.operator === "+"
        ? isNumericKey(target.left, context, seen) || isNumericKey(target.right, context, seen)
        : NUMERIC_OPERATORS.has(target.operator ?? "");
    case "MemberExpression":
      return getMemberPropertyName(target) === "length";
    case "CallExpression": {
      const callee = unwrapExpression(target.callee);
      return (
        getIdentifierName(unwrapExpression(callee?.object)) === "Math" ||
        NUMERIC_METHODS.has(getMemberPropertyName(callee) ?? "")
      );
    }
    case "Identifier": {
      const variable = findVariable(target, context);
      return variable !== undefined && holdsNumber(variable, context, seen);
    }
    default:
      return false;
  }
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
        if (member.computed && !isStaticKey(member.property) && !isNumericKey(member.property, context)) {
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
