import {
  enclosingFunction,
  findVariable,
  FUNCTION_TYPES,
  getIdentifierName,
  getMemberPropertyName,
  getStringValue,
  importedName,
  isTransparentWrapper,
  nameOf,
  resolveStaticStringValues,
  unwrapExpression,
  type AstNode,
  type RuleContext,
  type RuleModule,
} from "../ast.ts";

/** They answer yes or no, and never throw on a no. Each with the arguments it takes before a callback. */
const CHECKS: Readonly<Record<string, number>> = {
  "@node-rs/argon2 verify": 3,
  "@node-rs/argon2 verifySync": 3,
  "@node-rs/bcrypt compare": 2,
  "@node-rs/bcrypt compareSync": 2,
  "@node-rs/bcrypt verify": 2,
  "@node-rs/bcrypt verifySync": 2,
  "argon2 verify": 3,
  "bcrypt compare": 2,
  "bcrypt compareSync": 2,
  "bcryptjs compare": 2,
  "bcryptjs compareSync": 2,
  "bun password.verify": 3,
  "bun password.verifySync": 3,
  "crypto timingSafeEqual": 2,
  "crypto verify": 4,
  "hono/utils/buffer timingSafeEqual": 3,
};
/** Hono's `Context` answers with these. The handler has to return what they make. */
const HONO_ANSWERS = new Set(["body", "html", "json", "notFound", "redirect", "text"]);
const ANSWER_MAKERS = new Set(["NextResponse", "Response"]);
const ANSWERS = new Set(["error", "json", "next", "redirect", "rewrite"]);

/** For a user who isn't there, sign-in compares with a made-up hash, so that it takes as long as for one who is. */
function takesTimeOnly(call: AstNode): boolean {
  const names = (call.arguments ?? []).map((argument) => nameOf(argument) ?? "");
  // `HASH_FOR_NO_USER`, and as the first argument for argon2.
  return names.some((name) => /decoy|dummy|fake|no_?user|placeholder|^(?:default|invalid|timing)\w*hash$/i.test(name));
}

/** Whether the call asks a yes-or-no question about a secret, a signature or input, and only returns the answer. */
function isCheck(call: AstNode, context: RuleContext): boolean {
  const callee = unwrapExpression(call.callee);
  const method = getMemberPropertyName(callee);
  const args = call.arguments ?? [];
  if (method === "safeParse" || method === "safeParseAsync") return true;
  const owner = callee?.type === "MemberExpression" ? unwrapExpression(callee.object) : undefined;
  // `crypto.subtle.verify(…)`, on Workers `crypto.subtle.timingSafeEqual(a, b)`, `Bun.password.verify(…)` and
  // `createVerify("sha256").update(data).verify(key, signature)`.
  if (/^(?:timingSafeEqual|verify)$/.test(method ?? "") && getMemberPropertyName(owner) === "subtle") return true;
  if (getMemberPropertyName(owner) === "password" && getIdentifierName(owner?.object) === "Bun") {
    return method?.startsWith("verify") === true;
  }
  if (method === "verify" && owner !== undefined && startsWithVerifier(owner, context)) return true;
  const imported = importedName(callee, context);
  // `import { safeParse } from "valibot"`, and Zod's functions of the same name.
  if (/^(?:valibot|zod)(?:\/|$)/.test(imported?.from ?? "") && /^safeParse(?:Async)?$/.test(imported?.name ?? "")) {
    return true;
  }
  const own = CHECKS[`${imported?.from.replace(/^node:/, "") ?? ""} ${imported?.name ?? ""}`];
  return own !== undefined && args.length <= own && !FUNCTION_TYPES.has(args.at(-1)?.type ?? "");
}

function startsWithVerifier(owner: AstNode, context: RuleContext): boolean {
  let first: AstNode | undefined = owner;
  while (first?.type === "CallExpression") {
    const callee: AstNode | undefined = unwrapExpression(first.callee);
    if (importedName(callee, context)?.name === "createVerify") return true;
    first = callee?.type === "MemberExpression" ? unwrapExpression(callee.object) : undefined;
  }
  return false;
}

/** Ciphers with a tag that says whether the text was changed. Node.js compares it in `final()`, and nowhere before. */
const TAGGED_CIPHER = /(?:gcm|ocb|poly1305)$/i;
/** They return the cipher itself. */
const CIPHER_SETTERS = new Set(["setAAD", "setAuthTag", "setAutoPadding"]);

/** The whole of `(cipher as Decipher)`. */
function withWrappers(node: AstNode): AstNode {
  let whole = node;
  while (whole.parent != null && isTransparentWrapper(whole.parent)) whole = whole.parent;
  return whole;
}

/** `update` in `cipher.update(…)`, or undefined when the cipher goes somewhere else. */
function methodOn(cipher: AstNode): string | undefined {
  const whole = withWrappers(cipher);
  return whole.parent?.type === "MemberExpression" && whole.parent.object === whole ? nameOf(whole.parent) : undefined;
}

/**
 * Whether a cipher gives out its text, and nothing here asks for `final()`. False too when another function or a stream
 * gets the cipher, and may end it.
 */
function isLeftOpen(cipher: AstNode, context: RuleContext): boolean {
  const whole = withWrappers(cipher);
  const { parent } = whole;
  const chained = methodOn(cipher);
  if (chained !== undefined) {
    const call = parent?.parent;
    const isSet = CIPHER_SETTERS.has(chained) && call?.type === "CallExpression" && call.callee === parent;
    return chained === "update" || (isSet && isLeftOpen(call, context));
  }
  const isAssigned = parent?.type === "AssignmentExpression" && parent.right === whole;
  const name = parent?.type === "VariableDeclarator" ? parent.id : isAssigned ? parent.left : undefined;
  const uses = name == null ? [] : (findVariable(name, context)?.references ?? []);
  let gives = false;
  for (const ref of uses) {
    if (ref.isWrite?.() === true) continue;
    const method = methodOn(ref.identifier);
    if (method === "update") gives = true;
    else if (!CIPHER_SETTERS.has(method ?? "")) return false;
  }
  return gives;
}

/**
 * `c.json(…)` for the first parameter `c` of a Hono handler, `Response.json(…)` or `new Response(…)`. With `await`, only
 * for a name that nothing else has: `await res.json(Schema)` reads an answer, and `await client.json(body)` sends one.
 */
function makesAnswer(made: AstNode, usesHono: boolean, isAwaited: boolean): boolean {
  const callee = unwrapExpression(made.callee);
  if (made.type === "NewExpression") return ANSWER_MAKERS.has(getIdentifierName(callee) ?? "");
  const method = getMemberPropertyName(callee) ?? "";
  const owner = getIdentifierName(unwrapExpression(callee?.object));
  if (owner === undefined) return false;
  if (ANSWER_MAKERS.has(owner)) return ANSWERS.has(method);
  if (!usesHono || !HONO_ANSWERS.has(method) || (isAwaited && !/^(?:c|context|ctx)$/.test(owner))) return false;
  for (let fn = enclosingFunction(made); fn !== undefined; fn = enclosingFunction(fn)) {
    if (fn.params?.some((param) => getIdentifierName(param) === owner) === true) return true;
  }
  return false;
}

export const noDroppedCheck: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Refuse a check whose answer nobody reads (`timingSafeEqual(a, b);`), an AES-GCM text that is read with no `final()`, and an answer that a handler makes and does not return (`c.json({ error }, 403);`).",
    },
    messages: {
      dropped:
        "Nobody reads the answer of `{{name}}`, so the code goes on when the check fails. Stop there: `if (!{{name}}(…)) return deny();`.",
      unfinished:
        "Nothing calls `final()` on this cipher, and only `final()` compares the tag, so a text that someone changed is read as a real one. Join `decipher.update(…)` with `decipher.final()`, and use neither when it throws.",
      unsentAnswer:
        "This makes an answer and does not send it, so the code after it runs and its answer goes out instead. Write `return` before it.",
    },
    schema: [],
  },
  create(context) {
    let usesHono = false;
    return {
      ImportDeclaration(node) {
        usesHono ||= /^@?hono(?:\/|$)/.test(getStringValue(node.source) ?? "");
      },
      CallExpression(node) {
        const { from, name } = importedName(node.callee, context) ?? {};
        if (name !== "createDecipheriv" || !/^(?:node:)?crypto$/.test(from ?? "")) return;
        const isTagged = resolveStaticStringValues(node.arguments?.[0], context).some((mode) =>
          TAGGED_CIPHER.test(mode),
        );
        if (isTagged && isLeftOpen(node, context)) context.report({ node, messageId: "unfinished" });
      },
      ExpressionStatement(node) {
        let whole = unwrapExpression(node.expression);
        // `isAdmin(c) || c.json({ error }, 403);`.
        if (whole?.type === "LogicalExpression") whole = unwrapExpression(whole.right);
        // `void compare(password, hash)` only quiets `no-floating-promises`.
        let isAwaited = false;
        while (whole?.type === "AwaitExpression" || (whole?.type === "UnaryExpression" && whole.operator === "void")) {
          isAwaited ||= whole.type === "AwaitExpression";
          whole = unwrapExpression(whole.argument);
        }
        const made = whole;
        if (made?.type !== "CallExpression" && made?.type !== "NewExpression") return;
        if (made.type === "CallExpression" && isCheck(made, context) && !takesTimeOnly(made)) {
          const callee = unwrapExpression(made.callee);
          const name = getMemberPropertyName(callee) ?? getIdentifierName(callee) ?? "";
          context.report({ node, messageId: "dropped", data: { name } });
        } else if (makesAnswer(made, usesHono, isAwaited)) {
          context.report({ node, messageId: "unsentAnswer" });
        }
      },
    };
  },
};
