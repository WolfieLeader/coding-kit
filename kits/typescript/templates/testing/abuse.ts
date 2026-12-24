/**
 * Copy-and-adapt test helpers for what only the running app knows, and no linter can see. Each returns a line for each
 * problem, and none for an app that holds:
 *
 *     const send = (request: Request) => app.fetch(request);
 *     const invoice = (caller: Caller) => new Request("http://localhost/invoices/1", { headers: caller });
 *
 *     it("keeps an invoice from everyone but its owner", async () => {
 *       expect(await strangerProblems(send, { "GET /invoices/1": invoice }, alice, bob)).toStrictEqual([]);
 *     });
 *
 * - `strangerProblems`: another customer asks for a record by its ID.
 * - `guessProblems`: someone tries one password after another.
 * - `tellingProblems`: the answer to a wrong password says who has an account.
 * - `amountProblems`: a transfer of −100 takes the money instead.
 * - `raceProblems`: twenty requests at once spend the same balance or coupon. Run it on the real database.
 */

export type Send = (request: Request) => Response | Promise<Response>;
/** The headers of a signed-in caller: `{ cookie: "session=…" }`. */
export type Caller = Readonly<Record<string, string>>;

/** Sends a request, and drops the body of the answer: one that nobody reads can hold the connection open. */
async function ask(send: Send, request: Request): Promise<Response> {
  const answer = await send(request);
  await answer.body?.cancel();
  return answer;
}

/** `records` has a request for each record that `owner` has. Add every route with an ID in it. */
export async function strangerProblems(
  send: Send,
  records: Readonly<Record<string, (caller: Caller) => Request>>,
  owner: Caller,
  stranger: Caller,
): Promise<string[]> {
  const problems: string[] = [];
  for (const [name, request] of Object.entries(records)) {
    const { status } = await ask(send, request(stranger));
    if (status !== 403 && status !== 404) problems.push(`${name}: answers ${String(status)} to a stranger, not 404`);
    // After the stranger, so a record that the stranger deleted shows too.
    const own = await ask(send, request(owner));
    if (!own.ok) problems.push(`${name}: answers ${String(own.status)} to its owner. Send what the owner may do`);
  }
  return problems;
}

/**
 * `attempt` is a wrong password for one account. Each try claims another address, as a caller with many machines does,
 * so only a limit for the account stops it.
 */
export async function guessProblems(send: Send, attempt: () => Request, most = 20): Promise<string[]> {
  for (let i = 0; i < most; i += 1) {
    const request = attempt();
    // 198.18.0.0/15 is for tests (RFC 2544).
    const address = `198.18.${String((Math.floor(i / 254) % 254) + 1)}.${String((i % 254) + 1)}`;
    request.headers.set("x-forwarded-for", address);
    const { status } = await ask(send, request);
    if (status === 429) return [];
  }
  return [`answers ${String(most)} wrong passwords for one account, and never 429`];
}

/**
 * The same wrong password for an account that is there and for one that isn't. The time it takes tells too, and isn't
 * measured here: hash the password in both cases.
 */
export async function tellingProblems(send: Send, known: Request, unknown: Request): Promise<string[]> {
  const read = async (request: Request): Promise<Record<string, string>> => {
    const answer = await send(request);
    const names = [...answer.headers.keys()].filter((name) => name !== "content-length");
    return {
      status: String(answer.status),
      body: await answer.text(),
      headers: names.join(", "),
      location: answer.headers.get("location") ?? "",
    };
  };
  const there = await read(known);
  // A page that isn't there, or a crash, says the same about everyone.
  if (there["status"] === "404" || Number(there["status"]) >= 500) {
    return [`answers ${there["status"] ?? ""} to a wrong password. Send what the app takes`];
  }
  const missing = await read(unknown);
  return Object.keys(there)
    .filter((part) => there[part] !== missing[part])
    .map((part) => `the ${part} says who has an account: ${there[part] ?? ""} | ${missing[part] ?? ""}`);
}

/** Nothing, less than that, a part of the smallest coin, and more than a number holds exactly. */
const NO_AMOUNTS: readonly unknown[] = [0, -1, -0.01, 0.001, 1e21];

/** `pay` sends an amount. It has to take 1, or a refusal says nothing about the amount. */
export async function amountProblems(
  send: Send,
  pay: (amount: unknown) => Request,
  refused: readonly unknown[] = NO_AMOUNTS,
): Promise<string[]> {
  const problems: string[] = [];
  for (const amount of refused) {
    const { status } = await ask(send, pay(amount));
    if (status !== 400 && status !== 422) problems.push(`answers ${String(status)} to ${String(amount)}, not 400`);
  }
  const { ok, status } = await ask(send, pay(1));
  if (!ok) problems.push(`answers ${String(status)} to 1. Send what the app takes`);
  return problems;
}

/** `request` is one that may succeed once: a coupon, the last seat, a payment of the whole balance. */
export async function raceProblems(send: Send, request: () => Request, count = 20): Promise<string[]> {
  const answers = await Promise.all(Array.from({ length: count }, async () => ask(send, request())));
  const won = answers.filter(({ ok }) => ok).length;
  return won === 1 ? [] : [`${String(won)} of ${String(count)} requests at once got through, not 1`];
}
