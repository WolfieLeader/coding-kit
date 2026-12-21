import { RuleTester } from "oxlint/plugins-dev";
import { describe, it } from "vitest";

import { codingKitRules } from "../../src/plugin/index.ts";

RuleTester.describe = describe;
RuleTester.it = it;

const tsTester = new RuleTester({
  languageOptions: {
    parserOptions: {
      lang: "tsx",
    },
  },
});

function getRule(name: string) {
  const rule = codingKitRules[name];
  if (rule === undefined) {
    throw new Error(`Missing coding-kit rule: ${name}`);
  }
  return rule as unknown as Parameters<RuleTester["run"]>[1];
}

const NAV =
  'import { forbidden, notFound, permanentRedirect, redirect, unauthorized, unstable_rethrow } from "next/navigation";';

// Next's `redirect`, `permanentRedirect`, `notFound`, `forbidden` and `unauthorized` return `never`: they throw.
tsTester.run("throw-route-answers (Next.js)", getRule("throw-route-answers"), {
  valid: [
    // A bare call is how Next is used: it throws by itself.
    `${NAV} async function action() { redirect("/login"); }`,
    { code: `${NAV} function page() { notFound(); }`, options: [{ requireThrow: true }] },
    // Called after the try, as the docs say.
    `${NAV} async function action() { try { await save(); } catch (error) { log(error); } redirect("/done"); }`,
    // The catch hands Next's errors back first.
    `${NAV} async function action() { try { redirect("/x"); } catch (error) { unstable_rethrow(error); log(error); } }`,
    `${NAV} async function action() { try { notFound(); } catch (error) { if (isNextError(error)) throw error; log(error); } }`,
    `${NAV} async function action() { try { forbidden(); } finally { done(); } }`,
    // A callback runs later or elsewhere; the try does not lexically hold the call.
    `${NAV} async function action() { try { await run(() => redirect("/x")); } catch (error) { log(error); } }`,
    // TanStack's redirect returns a value: returning it from a try is not caught.
    'import { redirect } from "@tanstack/react-router"; function load() { try { return redirect({ to: "/login" }); } catch (error) { log(error); } }',
    'import { redirect } from "@tanstack/react-router"; function load() { try { throw redirect({ to: "/login" }); } catch (error) { if (isRedirect(error)) throw error; } }',
    // Not Next's function.
    "async function action() { try { redirect('/x'); } catch { return null; } }",
  ],
  invalid: [
    {
      code: `${NAV} async function action() { try { await save(); redirect("/done"); } catch (error) { console.error(error); } }`,
      errors: [{ messageId: "caught" }],
    },
    {
      code: `${NAV} async function page() { try { forbidden(); } catch { return null; } }`,
      errors: [{ messageId: "caught" }],
    },
    {
      code: `${NAV} async function page() { try { if (!user) unauthorized(); } catch (error) { return { error }; } }`,
      errors: [{ messageId: "caught" }],
    },
    {
      code: 'import * as nav from "next/navigation"; async function action() { try { nav.permanentRedirect("/x"); } catch (error) { log(error); } }',
      errors: [{ messageId: "caught" }],
    },
    {
      // Rethrowing a different value still swallows the redirect.
      code: `${NAV} async function page() { try { notFound(); } catch (error) { throw new Error("failed", { cause: error }); } }`,
      errors: [{ messageId: "caught" }],
    },
    {
      code: `${NAV} async function page() { try { permanentRedirect("/new"); } catch (error) { log(error); } }`,
      errors: [{ messageId: "caught" }],
    },
    {
      code: 'import { redirect } from "@tanstack/react-router"; function load() { try { throw redirect({ to: "/login" }); } catch (error) { log(error); } }',
      errors: [{ messageId: "caught" }],
    },
  ],
});

tsTester.run("safe-redirect (Next.js)", getRule("safe-redirect"), {
  valid: [
    `${NAV} redirect("/login");`,
    `${NAV} permanentRedirect(\`/orders/\${id}\`);`,
    `${NAV} redirect(safeRedirect(next));`,
    // A local function named redirect is not Next's.
    "function redirect(url: string) { return url; } redirect(next);",
  ],
  invalid: [
    {
      code: `${NAV} export default async function Page({ searchParams }) { const { next } = await searchParams; redirect(next); }`,
      errors: [{ messageId: "unsafeRedirect" }],
    },
    {
      code: 'import { permanentRedirect as moved } from "next/navigation"; moved(target);',
      errors: [{ messageId: "unsafeRedirect" }],
    },
    {
      code: `${NAV} redirect("//evil.example");`,
      errors: [{ messageId: "unsafeRedirect" }],
    },
    {
      code: 'import * as nav from "next/navigation"; nav.redirect(formData.get("next"));',
      errors: [{ messageId: "unsafeRedirect" }],
    },
  ],
});

tsTester.run("require-server-input-validation", getRule("require-server-input-validation"), {
  valid: [
    '"use server"; export async function save(input: unknown) { return parse(input); }',
    '"use server"; export async function save(formData: FormData) { return formData.get("name"); }',
    '"use server"; export async function save(_state: unknown, formData: FormData) {}',
    '"use server"; export async function save(id: unknown, formData?: FormData) {}',
    '"use server"; export async function save(...args: unknown[]) {}',
    '"use server"; export async function refresh() {}',
    '"use server"; export type Result = { ok: boolean };',
    // Not exported: not an action.
    '"use server"; async function helper(id: string) {} export async function save(input: unknown) {}',
    // No directive: an ordinary module.
    "export async function save(id: string) {}",
    // A directive that is not the first statement is a string.
    'import x from "x"; "use server"; export async function save(id: string) {}',
    // An inline action that validates its input.
    'export default function Page() { async function save(formData: FormData) { "use server"; } return <form action={save} />; }',
    // Other directives.
    '"use client"; export function Button({ label }: { label: string }) { return <button>{label}</button>; }',
    'async function cached(id: string) { "use cache"; return id; }',
  ],
  invalid: [
    {
      // Next's own example: `db.user.create({ data })` stores any field the caller sends.
      code: '"use server"; export async function createUser(data: { name: string; email: string }) { await db.user.create({ data }); }',
      errors: [{ messageId: "typedInput" }],
    },
    {
      code: '"use server"; export async function updateUser(userId: string, formData: FormData) {}',
      errors: [{ messageId: "typedInput" }],
    },
    {
      code: '"use server"; export async function save(prevState: State, formData: FormData) {}',
      errors: [{ messageId: "typedInput" }],
    },
    {
      code: '"use server"; export const remove = async (id: number) => {};',
      errors: [{ messageId: "typedInput" }],
    },
    {
      code: '"use server"; export default async function (input: any) {}',
      errors: [{ messageId: "typedInput" }],
    },
    {
      code: '"use server"; export async function save({ id }: { id: string }) {}',
      errors: [{ messageId: "typedInput" }],
    },
    {
      code: '"use server"; export async function save(limit: number = 10) {}',
      errors: [{ messageId: "typedInput" }],
    },
    {
      code: '"use server"; export async function save(...ids: string[]) {}',
      errors: [{ messageId: "typedInput" }],
    },
    {
      code: '"use server"; export const save = async function (input: Input) {};',
      errors: [{ messageId: "typedInput" }],
    },
    {
      code: 'export default function Page() { async function remove(id: string) { "use server"; await db.delete(id); } return <form action={remove.bind(null, "1")} />; }',
      errors: [{ messageId: "typedInput" }],
    },
    {
      code: 'export default function Page() { return <form action={async (formData: FormData, extra: Extra) => { "use server"; }} />; }',
      errors: [{ messageId: "typedInput" }],
    },
  ],
});

tsTester.run("no-public-env-secret", getRule("no-public-env-secret"), {
  valid: [
    "const url = process.env.NEXT_PUBLIC_API_URL;",
    "const key = process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY;",
    "const secret = process.env.STRIPE_SECRET_KEY;",
    "const flag = import.meta.env.VITE_SENTRY_DSN;",
    "const { NEXT_PUBLIC_SITE_URL } = process.env;",
    "const value = env.NEXT_PUBLIC_CLIENT_SECRET;",
  ],
  invalid: [
    {
      code: "const key = process.env.NEXT_PUBLIC_STRIPE_SECRET_KEY;",
      errors: [{ messageId: "publicSecret" }],
    },
    {
      code: 'const key = process.env["NEXT_PUBLIC_SUPABASE_SERVICE_ROLE_KEY"];',
      errors: [{ messageId: "publicSecret" }],
    },
    {
      code: "const pw = import.meta.env.VITE_ADMIN_PASSWORD;",
      errors: [{ messageId: "publicSecret" }],
    },
    {
      code: "const pem = import.meta.env.PUBLIC_SIGNING_PRIVATE_KEY;",
      errors: [{ messageId: "publicSecret" }],
    },
    {
      code: "const { NEXT_PUBLIC_JWT_SECRET: secret } = process.env;",
      errors: [{ messageId: "publicSecret" }],
    },
  ],
});
