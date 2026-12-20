import * as z from "zod";

export const User = z.object({
  name: z.string().min(1).max(100),
  email: z.email(),
  age: z.int().min(0).max(150),
  role: z.enum(["admin", "member"]),
  handle: z.string().regex(/^[a-z][a-z0-9_]{2,15}$/),
  score: z.number().multipleOf(0.5).optional(),
  website: z.url().optional(),
  tags: z.array(z.string().min(1).max(20)).max(10),
  address: z.object({ city: z.string(), zip: z.string().length(5) }).nullable(),
});

export const Users = z.array(User);

// zod checks an intersection with its own mergeValues helper, which the generated module imports.
export const Named = z.intersection(z.object({ name: z.string() }), z.object({ age: z.number() }));

export const Event = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("click"), x: z.number(), y: z.number() }),
  z.object({ kind: z.literal("key"), key: z.string().max(1) }),
]);

// A callback cannot be written to a file, so this one keeps zod's parser.
export const Even = z.number().refine((n) => n % 2 === 0, "must be even");

type Tree = { readonly value: number; readonly children: readonly Tree[] };
// A schema that refers to itself cannot be compiled.
export const Tree: z.ZodType<Tree> = z.object({ value: z.number(), children: z.array(z.lazy(() => Tree)) });

export const notASchema = 42;
