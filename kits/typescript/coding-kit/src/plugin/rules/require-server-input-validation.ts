import {
  FUNCTION_TYPES,
  claimsNothing,
  createModuleImportTracker,
  enclosingFunction,
  findVariable,
  getBlockStatements,
  getIdentifierName,
  getMemberPropertyName,
  getObjectProperty,
  getPropertyName,
  getStringValue,
  hasSpreadElement,
  hasUseServerDirective,
  isAstNode,
  isTransparentWrapper,
  nameOf,
  resolveConstExpr,
  unwrapExpression,
  type AstNode,
  type RuleContext,
  type RuleModule,
} from "../ast.ts";
import { CONNECT_SERVER_MODULES, resolveConnectServer } from "../connect.ts";
import { PARSES, REQUEST_NAMES } from "../origin.ts";

const ASTRO_ACTIONS = new Set(["astro:actions"]);
// `createValidateInterceptor` and per-handler `createValidator` come from these (@connectrpc/validate 0.2.0).
const PROTOVALIDATE_MODULES = new Set(["@connectrpc/validate", "@bufbuild/protovalidate"]);

/** The type written on a parameter, through defaults and rest elements, or undefined when none is written. */
function getParamType(param: AstNode): AstNode | undefined {
  const target = param.type === "AssignmentPattern" ? param.left : param;
  const annotation =
    target?.typeAnnotation ?? (target?.type === "RestElement" ? target.argument?.typeAnnotation : undefined);
  return isAstNode(annotation?.typeAnnotation) ? annotation.typeAnnotation : undefined;
}

/** `unknown`, `FormData`, `{ id: unknown }`, or a union of those: the code has to look before it uses the value. */
function isUntrustedType(type: AstNode | null | undefined): boolean {
  if (type?.type === "TSUnionType") return (type.types ?? []).every((member) => isUntrustedType(member));
  return (
    (type?.type === "TSTypeReference" && getIdentifierName(type.typeName) === "FormData") || claimsNothing(type, true)
  );
}

/** Drizzle and Kysely write these to a row, whatever fields they hold. */
const WRITES = new Set(["set", "values"]);

/** The whole of `await c.req.json().catch(() => null)`, from the call of `json`. */
function awaited(call: AstNode): AstNode {
  let value = call;
  for (let parent = value.parent; parent != null; parent = value.parent) {
    const isCaught = getMemberPropertyName(parent) === "catch" && parent.object === value;
    if (isCaught && parent.parent?.type === "CallExpression") value = parent.parent;
    else if (parent.type === "AwaitExpression" || isTransparentWrapper(parent)) value = parent;
    else break;
  }
  return value;
}

const READERS = new Set(["Date", "JSON"]);

/** Whether a schema gets the value: `zReset.parse(body)`, `Schema.decodeUnknownSync(Reset)(body)`. */
function isParsed(value: AstNode): boolean {
  const call = value.parent;
  if (call?.type !== "CallExpression") return false;
  const callee = unwrapExpression(call.callee);
  const parser = callee?.type === "CallExpression" ? unwrapExpression(callee.callee) : callee;
  // `JSON.parse(raw)` and `decode(token)` read the text, and check nothing in it.
  const isReader =
    parser?.type === "Identifier" || READERS.has(getIdentifierName(unwrapExpression(parser?.object)) ?? "");
  return PARSES.test(nameOf(parser) ?? "") && !isReader;
}

/** Whether the code uses the value, or the parameter, only to give it to a schema. */
function isOnlyParsed(value: AstNode, context: RuleContext): boolean {
  if (isParsed(value)) return true;
  const { parent } = value;
  const name = parent?.type === "VariableDeclarator" ? parent.id : value.type === "Identifier" ? value : undefined;
  const variable = name == null ? undefined : findVariable(name, context);
  if (variable === undefined) return false;
  const uses = variable.references.filter(({ init }) => init !== true);
  return uses.length > 0 && uses.every(({ identifier }) => isParsed(identifier));
}

/** The type that TypeScript takes for the body from the code around it: `const body: Reset = …`, `(): Promise<Reset> => …`. */
function expectedType(value: AstNode): AstNode | null | undefined {
  const { parent } = value;
  if (parent?.type === "VariableDeclarator") return parent.id?.typeAnnotation?.typeAnnotation;
  if (parent?.type !== "ReturnStatement" && parent?.type !== "ArrowFunctionExpression") return undefined;
  const type = enclosingFunction(value)?.returnType?.typeAnnotation;
  return getIdentifierName(type?.typeName) === "Promise" ? type?.typeArguments?.params?.[0] : type;
}

/** `c.req.json<Reset>()`: the body gets a type, or goes into a row, and nothing checked it. */
function isTypedBody(call: AstNode, context: RuleContext): boolean {
  const callee = unwrapExpression(call.callee);
  if (getMemberPropertyName(callee) !== "json" || !REQUEST_NAMES.has(nameOf(callee?.object) ?? "")) return false;
  const value = awaited(call);
  const written =
    value.parent?.type === "CallExpression" && value.parent.arguments?.length === 1 ? value.parent : undefined;
  if (WRITES.has(getMemberPropertyName(unwrapExpression(written?.callee)) ?? "")) return true;
  const type = call.typeArguments?.params?.[0] ?? expectedType(value);
  return isAstNode(type) && !claimsNothing(type, true) && !isOnlyParsed(value, context);
}

/** True when an Astro Action handler reads its first parameter, the request input. */
function actionHandlerReadsInput(handler: AstNode | undefined, context: RuleContext): boolean {
  const fn = unwrapExpression(handler);
  if (fn?.type !== "ArrowFunctionExpression" && fn?.type !== "FunctionExpression") return false;
  const input = fn.params?.[0];
  if (input?.type === "ObjectPattern" || input?.type === "ArrayPattern") return true;
  const name = getIdentifierName(input);
  if (name === undefined || name.startsWith("_")) return false;
  const variable = context.sourceCode.getDeclaredVariables?.(fn).find((v) => v.name === name);
  return variable === undefined || variable.references.length > 0;
}

/** `defineAction({ handler })` with no `input`: Astro passes the raw JSON or FormData to the handler. */
function isUnvalidatedAction(node: AstNode, context: RuleContext): boolean {
  const options = resolveConstExpr(node.arguments?.[0], context);
  if (options?.type !== "ObjectExpression" || hasSpreadElement(options)) return false;
  if (getObjectProperty(options, "input") !== undefined) return false;
  const handler = getObjectProperty(options, "handler")?.value;
  return actionHandlerReadsInput(isAstNode(handler) ? handler : undefined, context);
}

function handlerReadsDataParam(handlerArg: AstNode | undefined): boolean {
  const fn = unwrapExpression(handlerArg);
  if (fn === undefined) return false;
  if (fn.type !== "ArrowFunctionExpression" && fn.type !== "FunctionExpression") return false;
  const firstParam = fn.params?.[0];
  if (firstParam === undefined) return false;

  if (firstParam.type === "ObjectPattern") {
    for (const prop of firstParam.properties ?? []) {
      if (prop.type === "Property" && getPropertyName(prop.key, Boolean(prop.computed)) === "data") {
        return true;
      }
      if (prop.type === "RestElement") return true;
    }
    return false;
  }

  // `handler((ctx) => ...)` — check if `ctx.data` is referenced via source text (cheap & safe).
  const paramName = getIdentifierName(firstParam);
  return paramName !== undefined;
}

/** Whether a middleware validates the input: its chain calls `.validator(...)`, or it is imported under a name that says so. */
function middlewareValidates(node: AstNode | null | undefined, context: RuleContext): boolean {
  const target = resolveConstExpr(node, context);
  if (target?.type === "ArrayExpression") {
    return (target.elements ?? []).some((element) => middlewareValidates(element, context));
  }
  const name = getIdentifierName(target);
  if (name !== undefined) return /valid|schema|parse/i.test(name);
  let cur = target;
  while (cur?.type === "CallExpression") {
    const callee = unwrapExpression(cur.callee);
    if (callee?.type !== "MemberExpression") return false;
    if (getMemberPropertyName(callee) === "validator") return true;
    cur = unwrapExpression(callee.object);
  }
  return false;
}

/** `(d: { id: string }) => d` or `(d) => d as T`: it gives the input a type and checks nothing. */
function isEmptyValidator(node: AstNode | undefined): boolean {
  const fn = unwrapExpression(node);
  if (fn?.type !== "ArrowFunctionExpression" && fn?.type !== "FunctionExpression") return false;
  const param = fn.params?.[0];
  const body = isAstNode(fn.body) ? fn.body : undefined;
  const statements = body?.type === "BlockStatement" ? getBlockStatements(body) : undefined;
  const returned = statements === undefined ? body : statements.length === 1 ? statements[0]?.argument : undefined;
  const name = getIdentifierName(param);
  if (param === undefined || name === undefined || getIdentifierName(unwrapExpression(returned)) !== name) return false;
  const type = getParamType(param);
  // Returned as `unknown`, it still has to be parsed in the handler.
  return returned?.type === "Identifier" ? type !== undefined && !isUntrustedType(type) : true;
}

/**
 * Walks a fluent chain back to `createServerFn`: whether the chain, or a middleware in it, validates the
 * input, or undefined when it does not start at `createServerFn`.
 */
function serverFnChainValidates(start: AstNode | null | undefined, context: RuleContext): boolean | undefined {
  let cur = unwrapExpression(start);
  let hasValidator = false;
  for (let depth = 0; depth < 8 && cur?.type === "CallExpression"; depth += 1) {
    const innerCallee = unwrapExpression(cur.callee);
    if (getIdentifierName(innerCallee) === "createServerFn") return hasValidator;
    if (innerCallee?.type !== "MemberExpression") return undefined;
    const chainMethod = getMemberPropertyName(innerCallee);
    if (chainMethod === "validator" || chainMethod === "inputValidator") hasValidator = true;
    if (chainMethod === "middleware" && middlewareValidates(cur.arguments?.[0], context)) hasValidator = true;
    cur = unwrapExpression(innerCallee.object);
  }
  return undefined;
}

export const requireServerInputValidation: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        'Require input validation on server functions that clients can call: `.validator(...)` on TanStack Start `createServerFn` handlers that read `data`, `input` on Astro Actions whose handler reads its input, `unknown` or `FormData` parameters on `"use server"` functions (Next.js Server Actions), a validation interceptor on Connect servers, and a schema on a request body before it gets a type (`c.req.json<T>()`). Also flags the removed pre-1.0 `.inputValidator(...)`.',
    },
    messages: {
      missingValidator:
        "Server function `createServerFn().handler(...)` reads untrusted input without `.validator(...)`. Validate input with the package's schema before `.handler(...)`.",
      emptyValidator:
        "This `.validator(...)` returns its input unchecked, so any client can send any value whatever the type says. Pass the package's schema, or return `schema.parse(input)`.",
      missingActionInput:
        "Astro Action `defineAction(...)` reads its input without `input`. Actions are public endpoints, so Astro passes the raw request to the handler; declare `input` with a schema from `astro/zod` so Astro validates it first.",
      typedInput:
        'A `"use server"` function is a public POST endpoint: any client can send any value as this argument, whatever its type says. Type it `unknown` (or `FormData`) and parse it with the package\'s schema before use.',
      missingConnectValidation:
        "`{{method}}` hands request messages to the handlers unchecked: the `buf.validate` rules in your `.proto` files run only when protovalidate is called. Add `interceptors: [createValidateInterceptor()]` from `@connectrpc/validate`, so every request message, streams included, is checked before its handler.",
      typedBody:
        'A type on `json()` checks nothing: a client can send `{"ne": ""}` where the type says text, leave a field out, or add `isAdmin`. Read the body as `unknown` and parse it with the package\'s schema, or validate it on the route (Hono: `zValidator("json", schema)`).',
      staleInputValidator:
        "TanStack Start v1 stabilized `.validator(...)` (replacing `.inputValidator(...)`). Rename `.inputValidator(...)` to `.validator(...)`.",
    },
    schema: [],
  },
  create(context) {
    const actions = createModuleImportTracker(ASTRO_ACTIONS);
    let fileIsServer = false;
    const checked = new Set<AstNode>();
    // A Connect server is reported only when the file sets no interceptors anywhere (a router, a
    // service, or a helper may add validation) and never imports protovalidate.
    const connect = createModuleImportTracker(CONNECT_SERVER_MODULES);
    const connectServers: { readonly node: AstNode; readonly name: string }[] = [];
    let validatesRpc = false;

    const checkConnectServer = (node: AstNode): boolean => {
      if (!connect.hasImport()) return false;
      const server = resolveConnectServer(node, connect, context);
      if (server === undefined) return false;
      const options = server.options === undefined ? undefined : resolveConstExpr(server.options, context);
      if (server.options === undefined || (options?.type === "ObjectExpression" && !hasSpreadElement(options))) {
        connectServers.push({ node, name: server.name });
      }
      return true;
    };

    // A `"use server"` function: every typed parameter must admit any value.
    const checkServerFunction = (fn: AstNode | null | undefined): void => {
      const target = unwrapExpression(fn);
      if (target === undefined || !FUNCTION_TYPES.has(target.type) || checked.has(target)) return;
      checked.add(target);
      for (const param of target.params ?? []) {
        const type = getParamType(param);
        if (type !== undefined && !isUntrustedType(type) && !isOnlyParsed(param, context)) {
          context.report({ node: param, messageId: "typedInput" });
        }
      }
    };

    // `export { save }` and `export default save` export a function the module declares
    // elsewhere: find that declaration among the module's statements.
    let program: AstNode | undefined;
    const checkExportedName = (name: string | undefined): void => {
      if (name === undefined) return;
      for (const statement of program === undefined ? [] : getBlockStatements(program)) {
        const declaration = statement.type === "ExportNamedDeclaration" ? statement.declaration : statement;
        if (declaration?.type === "FunctionDeclaration" && getIdentifierName(declaration.id) === name) {
          checkServerFunction(declaration);
        }
        if (declaration?.type !== "VariableDeclaration") continue;
        for (const declarator of declaration.declarations ?? []) {
          if (getIdentifierName(declarator.id) === name) checkServerFunction(declarator.init);
        }
      }
    };

    const checkInline = (fn: AstNode): void => {
      if (
        isAstNode(fn.body) &&
        fn.body.type === "BlockStatement" &&
        hasUseServerDirective(getBlockStatements(fn.body))
      ) {
        checkServerFunction(fn);
      }
    };

    return {
      Program(node) {
        program = node;
        fileIsServer = hasUseServerDirective(getBlockStatements(node));
      },
      ExportNamedDeclaration(node) {
        if (!fileIsServer) return;
        if (node.source == null) {
          for (const specifier of node.specifiers ?? []) checkExportedName(getIdentifierName(specifier.local));
        }
        const declaration = node.declaration;
        if (declaration?.type === "VariableDeclaration") {
          for (const declarator of declaration.declarations ?? []) checkServerFunction(declarator.init);
          return;
        }
        checkServerFunction(declaration);
      },
      ExportDefaultDeclaration(node) {
        if (!fileIsServer) return;
        if (node.declaration?.type === "Identifier") checkExportedName(getIdentifierName(node.declaration));
        checkServerFunction(node.declaration);
      },
      FunctionDeclaration: checkInline,
      FunctionExpression: checkInline,
      ArrowFunctionExpression: checkInline,
      ImportDeclaration(node) {
        actions.onImportDeclaration(node);
        connect.onImportDeclaration(node);
        if (PROTOVALIDATE_MODULES.has(getStringValue(node.source) ?? "")) validatesRpc = true;
      },
      TSImportEqualsDeclaration(node) {
        connect.onImportEqualsDeclaration(node);
      },
      VariableDeclarator(node) {
        connect.onVariableDeclarator(node);
      },
      Property(node) {
        if (getPropertyName(node.key, Boolean(node.computed)) === "interceptors") validatesRpc = true;
      },
      "Program:exit"() {
        if (validatesRpc) return;
        for (const { node, name } of connectServers) {
          context.report({ node, messageId: "missingConnectValidation", data: { method: name } });
        }
      },
      CallExpression(node) {
        if (actions.resolveCallName(node.callee, context) === "defineAction") {
          if (isUnvalidatedAction(node, context)) context.report({ node, messageId: "missingActionInput" });
          return;
        }
        if (checkConnectServer(node)) return;
        const callee = unwrapExpression(node.callee);
        if (callee?.type !== "MemberExpression") return;
        const method = getMemberPropertyName(callee);
        if (method === "json") {
          if (isTypedBody(node, context)) context.report({ node, messageId: "typedBody" });
          return;
        }
        if (method !== "handler" && method !== "validator" && method !== "inputValidator") return;

        const hasValidator = serverFnChainValidates(callee.object, context);
        if (hasValidator === undefined) return;

        if (method === "validator") {
          if (isEmptyValidator(node.arguments?.[0])) context.report({ node, messageId: "emptyValidator" });
          return;
        }

        if (method === "inputValidator") {
          context.report({ node: callee.property ?? node, messageId: "staleInputValidator" });
          return;
        }

        if (!hasValidator && handlerReadsDataParam(node.arguments?.[0])) {
          const fn = unwrapExpression(node.arguments?.[0]);
          const firstParam = fn?.params?.[0];
          if (firstParam?.type === "Identifier") {
            const paramName = getIdentifierName(firstParam);
            const bodyText = isAstNode(fn?.body) ? context.sourceCode.getText(fn.body) : "";
            if (paramName !== undefined && !bodyText.includes(`${paramName}.data`)) {
              return;
            }
          }
          context.report({ node, messageId: "missingValidator" });
        }
      },
    };
  },
};
