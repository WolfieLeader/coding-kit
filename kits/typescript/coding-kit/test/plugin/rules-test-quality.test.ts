import { createTester, getRule } from "./rule-tester.ts";

const tester = createTester("ts");

const reported = (messageId: string, codes: readonly string[]) =>
  codes.map((code) => ({ code, errors: [{ messageId }] }));

tester.run("no-unfailable-test (tables and conditions)", getRule("no-unfailable-test"), {
  valid: [
    'test.each([1, 2])("adds %i", (n) => { expect(add(n)).toBe(n + 1); });',
    // The check is in the row.
    'test.each(cases)("%s", (_name, run) => { run(); });',
    'test.each(cases)("%s", ({ check }) => { check(); });',
    'it.for(cases)("$name", (row) => { row.run(); });',
    // They set tests up, and declare none.
    'describe.each([1, 2])("%i", (n) => { prepare(n); });',
    'test.each(cases)("%s", runCase);',
    'test.skipIf(isCI)("accepts an empty patch", () => { patch({}); });',
  ],
  invalid: reported("noAssertion", [
    'test.each([1, 2])("adds %i", (n) => { add(n); });',
    'test.each`a | b\n${1} | ${2}`("adds $a", ({ a, b }) => { add(a, b); });',
    'it.for([1, 2])("adds %i", (n) => { add(n); });',
    'it.skipIf(isCI)("adds", () => { add(1); });',
    'test.runIf(isCI)("adds", () => { add(1); });',
    'test.concurrent.each([1, 2])("adds %i", (n) => { add(n); });',
    'test.skipIf(isCI).each([1, 2])("adds %i", (n) => { add(n); });',
  ]),
});

tester.run("no-unfailable-test (helpers that end in a check)", getRule("no-unfailable-test"), {
  valid: [
    'it("shows the cart", () => { renderAndExpect("Cart"); });',
    'it("shows the cart", () => { page.runAssert(cart); });',
    'it("saves", () => { saveAndVerify(order); });',
    'it("saves", () => { orders.saveAndCheck(order); });',
  ],
  invalid: reported("noAssertion", [
    'it("toggles", () => { toggleCheckbox(box); });',
    'it("saves", () => { saveCheckpoint(state); });',
    'it("compiles", () => { compileMustache(text); });',
    'it("saves", () => { addAndCheckout(cart); });',
    'it("pays", () => { fillAndCheckout(cart); });',
  ]),
});

const check = "() => { expect(add(1, 2)).toBe(3); }";

tester.run("no-unfailable-test (the same body twice)", getRule("no-unfailable-test"), {
  valid: [
    `it("adds", ${check});\nit("adds more", () => { expect(add(2, 2)).toBe(4); });`,
    // Each group sets up its own state.
    `describe("admin", () => { beforeEach(signInAdmin); it("adds", ${check}); });\ndescribe("guest", () => { beforeEach(signOut); it("still adds", ${check}); });`,
    `test.each([1])("adds", ${check});\ntest.each([2])("adds more", ${check});`,
    `it.effect("adds", ${check});\nit.live("adds live", ${check});`,
    `it("adds", { retry: 1 }, ${check});\nit("adds more", { retry: 2 }, ${check});`,
    'it("a", runCase);\nit("b", runCase);',
    { code: `it("adds", ${check});\nit("adds more", ${check});`, options: [{ duplicateBody: false }] },
  ],
  invalid: reported("duplicateBody", [
    `it("adds", ${check});\nit("adds negatives", ${check});`,
    `describe("add", () => { it("adds", ${check}); it("adds negatives", ${check}); });`,
  ]),
});

const withShape = (codes: readonly string[]) => codes.map((code) => ({ code, options: [{ resultShapeOnly: true }] }));

tester.run("no-unfailable-test (only the shape of a result)", getRule("no-unfailable-test"), {
  valid: [
    'it("finds a user", () => { expect(findUser(1)).toBeDefined(); });',
    ...withShape([
      'it("finds a user", () => { const user = findUser(1); expect(user).toBeDefined(); expect(user.name).toBe("Ada"); });',
      'it("calls back", () => { run(done); expect(done).toHaveBeenCalledWith(1); });',
      'it("stays quiet", () => { run(done); expect(done).not.toHaveBeenCalled(); });',
      'it("finds none", () => { expect(findUser(0)).not.toBeDefined(); });',
      'it("throws", () => { expect(run).toThrow(); });',
      'it("does not throw on an empty list", () => { expect(() => run([])).not.toThrow(); });',
      'it("agrees", () => { expect(left() === right()).toBeTruthy(); });',
      'it("finds a user", () => { const user = findUser(1); expect(user).toBeDefined(); assertUser(user); });',
    ]),
  ],
  invalid: withShape([
    'it("finds a user", () => { expect(findUser(1)).toBeDefined(); });',
    'it("finds a user", async () => { expect(await findUser(1)).toBeTruthy(); });',
    'it("runs", () => { expect(() => run()).not.toThrow(); });',
    'it("calls back", () => { run(done); expect(done).toHaveBeenCalled(); expect(result).toBeDefined(); });',
    'test.each([1, 2])("finds %i", (id) => { expect(findUser(id)).toBeDefined(); });',
  ]).map((given) => ({ ...given, errors: [{ messageId: "resultShapeOnly" }] })),
});
