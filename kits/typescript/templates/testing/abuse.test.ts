import { isIPv4 } from "node:net";

import { describe, expect, it } from "vitest";

import {
  amountProblems,
  type Caller,
  guessProblems,
  raceProblems,
  type Send,
  strangerProblems,
  tellingProblems,
} from "./abuse.ts";

type Hole =
  | "address limit"
  | "any amount"
  | "any caller"
  | "no limit"
  | "race"
  | "telling body"
  | "telling location"
  | "telling status";

/** A bank with one mistake, or none. */
function bank(hole?: Hole): Send {
  const tries = new Map<string, number>();
  let hasInvoice = true;
  let balance = 1;

  const signIn = (email: string, request: Request): Response => {
    const key = hole === "address limit" ? (request.headers.get("x-forwarded-for") ?? "") : email;
    const count = (tries.get(key) ?? 0) + 1;
    tries.set(key, count);
    if (count > 5 && hole !== "no limit") return new Response("Too many tries", { status: 429 });
    if (hole === "telling location") {
      const location = email === "alice@example.com" ? "/sign-in?error=password" : "/sign-in?error=account";
      return new Response(null, { status: 303, headers: { location } });
    }
    if (email === "alice@example.com") return new Response("Wrong email or password", { status: 401 });
    if (hole === "telling status") return new Response("Wrong email or password", { status: 404 });
    return new Response(hole === "telling body" ? "No such account" : "Wrong email or password", {
      status: 401,
    });
  };
  const invoice = (request: Request): Response => {
    const isOwner = request.headers.get("cookie") === "session=alice";
    if (!hasInvoice || (!isOwner && hole !== "any caller")) return new Response(null, { status: 404 });
    if (request.method === "DELETE" && !isOwner) hasInvoice = false;
    return new Response("49.00");
  };
  const pay = async (amount: unknown): Promise<Response> => {
    const isAmount = typeof amount === "number" && amount > 0 && Number.isSafeInteger(amount * 100);
    if (!isAmount && hole !== "any amount") return new Response(null, { status: 400 });
    const before = balance;
    if (hole === "race") await Promise.resolve();
    if (hole !== "any amount" && before < Number(amount)) return new Response(null, { status: 409 });
    balance = before - Number(amount);
    return new Response(null, { status: 201 });
  };

  return async (request) => {
    const { pathname, searchParams } = new URL(request.url);
    if (pathname === "/invoices/1") return invoice(request);
    return pathname === "/sign-in" ? signIn(searchParams.get("email") ?? "", request) : pay(await request.json());
  };
}

const alice: Caller = { cookie: "session=alice" };
const bob: Caller = { cookie: "session=bob" };
const signIn = (email: string): Request =>
  new Request(`http://localhost/sign-in?email=${email}`, { method: "POST", body: "wrong" });
const pay = (amount: unknown): Request =>
  new Request("http://localhost/pay", { method: "POST", body: JSON.stringify(amount) });
const invoice =
  (method: string) =>
  (headers: Caller): Request =>
    new Request("http://localhost/invoices/1", { method, headers });
const records = { "GET /invoices/1": invoice("GET"), "DELETE /invoices/1": invoice("DELETE") };

/** Each helper on a bank with this hole. */
const CHECKS = {
  stranger: async (hole?: Hole) => strangerProblems(bank(hole), records, alice, bob),
  guess: async (hole?: Hole) => guessProblems(bank(hole), () => signIn("alice@example.com")),
  telling: async (hole?: Hole) =>
    tellingProblems(bank(hole), signIn("alice@example.com"), signIn("nobody@example.com")),
  amount: async (hole?: Hole) => amountProblems(bank(hole), pay),
  race: async (hole?: Hole) => raceProblems(bank(hole), () => pay(1)),
};

describe("abuse", () => {
  it.each(Object.entries(CHECKS))("%s: finds nothing in an app that holds", async (_name, check) => {
    expect(await check()).toStrictEqual([]);
  });

  it.each<[keyof typeof CHECKS, Hole, readonly string[]]>([
    [
      "stranger",
      "any caller",
      [
        "GET /invoices/1: answers 200 to a stranger, not 404",
        "DELETE /invoices/1: answers 200 to a stranger, not 404",
        "DELETE /invoices/1: answers 404 to its owner. Send what the owner may do",
      ],
    ],
    ["guess", "no limit", ["answers 20 wrong passwords for one account, and never 429"]],
    ["guess", "address limit", ["answers 20 wrong passwords for one account, and never 429"]],
    ["telling", "telling status", ["the status says who has an account: 401 | 404"]],
    ["telling", "telling body", ["the body says who has an account: Wrong email or password | No such account"]],
    [
      "telling",
      "telling location",
      ["the location says who has an account: /sign-in?error=password | /sign-in?error=account"],
    ],
    [
      "amount",
      "any amount",
      [
        "answers 201 to 0, not 400",
        "answers 201 to -1, not 400",
        "answers 201 to -0.01, not 400",
        "answers 201 to 0.001, not 400",
        "answers 201 to 1e+21, not 400",
      ],
    ],
    ["race", "race", ["20 of 20 requests at once got through, not 1"]],
  ])("%s: finds the hole %s", async (check, hole, problems) => {
    expect(await CHECKS[check](hole)).toStrictEqual(problems);
  });

  it.each([404, 500, 503])("says when a sign-in answers %i to everyone, and compares nothing", async (status) => {
    const send = () => new Response(null, { status });
    expect(await tellingProblems(send, signIn("alice@example.com"), signIn("nobody@example.com"))).toStrictEqual([
      `answers ${String(status)} to a wrong password. Send what the app takes`,
    ]);
  });

  it("claims an address of its own for each password", async () => {
    const addresses: string[] = [];
    const send = (request: Request): Response => {
      addresses.push(request.headers.get("x-forwarded-for") ?? "");
      return new Response(null, { status: 401 });
    };
    expect(await guessProblems(send, () => signIn("alice@example.com"), 600)).toHaveLength(1);
    expect(addresses.filter((address) => !isIPv4(address) || /\.(?:0|255)\b/.test(address))).toStrictEqual([]);
    expect(new Set(addresses).size).toBe(600);
  });

  it("leaves no answer open", async () => {
    let open = 0;
    const send = (): Response => {
      open += 1;
      return new Response(new ReadableStream({ cancel: () => void (open -= 1) }));
    };
    await strangerProblems(send, records, alice, bob);
    await guessProblems(send, () => signIn("alice@example.com"));
    await amountProblems(send, pay);
    await raceProblems(send, () => pay(1));
    expect(open).toBe(0);
  });

  it("says when it asked for something that nobody may do", async () => {
    expect(await strangerProblems(bank(), records, bob, bob)).toHaveLength(2);
    expect(await amountProblems(bank(), () => pay(-1))).toStrictEqual(["answers 400 to 1. Send what the app takes"]);
    expect(await raceProblems(bank(), () => pay(-1))).toStrictEqual(["0 of 20 requests at once got through, not 1"]);
  });
});
