import {
  findVariable,
  FUNCTION_TYPES,
  getIdentifierName,
  getMemberPropertyName,
  getObjectProperty,
  getPropertyName,
  getStringValue,
  importedName,
  invocationOf,
  isAstNode,
  isGlobalOrBareIdentifier,
  resolveConstExpr,
  resolveStaticBoolean,
  someNode,
  unwrapExpression,
  type AstNode,
  type RuleContext,
  type RuleModule,
} from "../ast.ts";
import { originOf } from "../origin.ts";

/** Node's `vm` runs its first argument. Its docs: "The node:vm module is not a security mechanism." */
const RUNNERS = new Set([
  "compileFunction",
  "runInContext",
  "runInNewContext",
  "runInThisContext",
  "Script",
  "SourceTextModule",
]);
/** Their data can name a class or a function that runs while it is read. */
const LIVE_FORMATS = new Set(["node-serialize unserialize", "v8 Deserializer", "v8 deserialize"]);
/** libxmljs2 fills in the entities of a file with these, and an entity can name a file on the server. */
const ENTITY_OPTIONS = new Set(["noent", "replaceEntities"]);

/** The bytes in `Buffer.from(bytes)` and `new Uint8Array(bytes)`. */
function bytesIn(node: AstNode | undefined, context: RuleContext): AstNode | undefined {
  const made = resolveConstExpr(node, context);
  return /^(?:Buffer\.from|new Uint8Array)\(/.test(context.sourceCode.getText(made)) ? made?.arguments?.[0] : node;
}

function isEval(options: AstNode | undefined, context: RuleContext): boolean {
  const target = resolveConstExpr(options, context);
  const value = target?.type === "ObjectExpression" ? getObjectProperty(target, "eval")?.value : undefined;
  return isAstNode(value) && resolveStaticBoolean(value, context) === true;
}

/** The globals that every function has a way to: `[].filter` and `(async () => {})` are functions. */
function isFunctionValue(node: AstNode | null | undefined, context: RuleContext): boolean {
  const target = resolveConstExpr(node, context);
  if (target === undefined) return false;
  if (FUNCTION_TYPES.has(target.type) || isGlobalOrBareIdentifier(target, "Function")) return true;
  if (target.type === "MemberExpression") {
    const owner = unwrapExpression(target.object);
    // `[].filter` and `"".at`, but not `config.filter`.
    return owner?.type === "ArrayExpression" || owner?.type === "Literal" || owner?.type === "TemplateLiteral";
  }
  const isPrototype = context.sourceCode.getText(target.callee ?? target) === "Object.getPrototypeOf";
  return isPrototype && isFunctionValue(target.arguments?.[0], context);
}

/**
 * Whether this is the `Function` constructor under a name that `eslint/no-new-func` doesn't know: `globalThis.Function`,
 * `(async () => {}).constructor`, or a const that holds one of them.
 */
function isHiddenFunctionConstructor(callee: AstNode | undefined, context: RuleContext): boolean {
  const target = resolveConstExpr(callee, context);
  if (isGlobalOrBareIdentifier(target, "Function")) {
    return target !== undefined && findVariable(target, context) === undefined;
  }
  return getMemberPropertyName(target) === "constructor" && isFunctionValue(target?.object, context);
}

/** `data:text/javascript,` with input after it, also through `btoa(input)`, which keeps every character of the code. */
function isInputAsModule(source: AstNode | null | undefined, context: RuleContext): boolean {
  const target = resolveConstExpr(source, context);
  const isData = someNode([target], (part) => {
    const text = part.type === "TemplateLiteral" ? part.quasis?.[0]?.value.cooked : getStringValue(part);
    return /^\s*data:/i.test(text ?? "");
  });
  return isData && someNode([target], (part) => originOf(part, context) === "request");
}

export const noCodeFromInput: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Refuse input that the server runs or loads: a request's value in `node:vm`, an `eval` worker, `import()`, `require()` or `v8.deserialize`, XML entities that name files, and Node's lenient HTTP parser.",
    },
    messages: {
      runsInput:
        "`{{name}}` runs what the request says with all rights of the server: `node:vm` is no sandbox. Parse the text and act on its parts, or run it in a separate process or service with no rights.",
      loadsInput:
        "The request picks the code that is loaded. Look the name up in a list of the modules you mean: `const load = PLUGINS[name]`.",
      trustsSender:
        "`{{name}}` trusts whoever wrote its bytes: they can build objects that the code does not expect, or crash it. Take JSON and check it with a schema.",
      followsEntities: "`{{name}}: true` puts in the files that the XML names, such as `/etc/passwd`. Leave it out.",
      lenientHttp:
        "`insecureHTTPParser` accepts requests that a proxy in front reads differently, so one visitor can hide a request in another's. Leave it out, and fix the client that needs it.",
    },
    schema: [],
  },
  create(context) {
    const checkLoad = (node: AstNode, source: AstNode | null | undefined): void => {
      if (originOf(source, context) === "request" || isInputAsModule(source, context)) {
        context.report({ node, messageId: "loadsInput" });
      }
    };
    const checkRun = (node: AstNode): void => {
      const { callee, args } = invocationOf(node, context);
      const [first, second] = args;
      const isHidden = isHiddenFunctionConstructor(callee, context);
      // `Reflect.construct(Function, [body])`, where `eslint/no-new-func` sees no call of it.
      const isIndirect = callee !== unwrapExpression(node.callee) && isGlobalOrBareIdentifier(callee, "Function");
      const isPlain = getIdentifierName(callee) === "Function" && !isIndirect;
      if (isHidden && !isPlain) {
        const isInput = args.some((arg) => originOf(arg, context) === "request");
        if (isInput) context.report({ node, messageId: "runsInput", data: { name: "Function" } });
        return;
      }
      const { from = "", name = "" } = importedName(callee, context) ?? {};
      const source = from.replace(/^node:/, "");
      const runs = (source === "vm" && RUNNERS.has(name)) || (source === "worker_threads" && isEval(second, context));
      if (runs && originOf(first, context) === "request") {
        context.report({ node, messageId: "runsInput", data: { name } });
      } else if (source === "worker_threads" && name === "Worker") {
        checkLoad(node, first);
      }
      if (LIVE_FORMATS.has(`${source} ${name}`) && originOf(bytesIn(first, context), context) === "request") {
        context.report({ node, messageId: "trustsSender", data: { name } });
      }
    };
    /** `require` of Node.js, and what `createRequire(import.meta.url)` made. */
    const isRequire = (callee: AstNode | undefined): boolean => {
      if (callee === undefined) return false;
      if (getIdentifierName(callee) === "require" && findVariable(callee, context) === undefined) return true;
      const made = resolveConstExpr(callee, context);
      const { from = "", name } = made?.type === "CallExpression" ? (importedName(made.callee, context) ?? {}) : {};
      return name === "createRequire" && /^(?:node:)?module$/.test(from);
    };
    return {
      CallExpression(node) {
        const { callee, args } = invocationOf(node, context);
        if (isRequire(callee)) checkLoad(node, args[0]);
        else checkRun(node);
      },
      NewExpression: checkRun,
      ImportExpression(node) {
        checkLoad(node, node.source);
      },
      Property(node) {
        const name = getPropertyName(node.key, Boolean(node.computed)) ?? "";
        const isEntity = ENTITY_OPTIONS.has(name);
        if (!isEntity && name !== "insecureHTTPParser") return;
        if (!isAstNode(node.value) || resolveStaticBoolean(node.value, context) !== true) return;
        context.report({ node, messageId: isEntity ? "followsEntities" : "lenientHttp", data: { name } });
      },
    };
  },
};
