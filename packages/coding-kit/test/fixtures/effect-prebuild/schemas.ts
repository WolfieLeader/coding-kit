import { Schema } from "effect";

/** Builds the schemas, so a test can make a second copy that Effect has compiled nothing for. */
export function build() {
  const User = Schema.Struct({
    name: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(100)),
    age: Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 150 })),
    role: Schema.Literals(["admin", "member"]),
    tags: Schema.Array(Schema.String.check(Schema.isMaxLength(20))),
    nickname: Schema.optional(Schema.String),
  });
  return {
    User,
    Users: Schema.Array(User),
    Event: Schema.Union([
      Schema.Struct({ kind: Schema.Literal("click"), x: Schema.Number, y: Schema.Number }),
      Schema.Struct({ kind: Schema.Literal("key"), key: Schema.String.check(Schema.isMaxLength(1)) }),
    ]),
    // A transformation: decoding parses the string, encoding formats the number.
    Port: Schema.NumberFromString.check(Schema.isInt(), Schema.isBetween({ minimum: 1, maximum: 65535 })),
    Even: Schema.Number.check(Schema.makeFilter((n) => n % 2 === 0, { title: "even" })),
  };
}

export const { User, Users, Event, Port, Even } = build();

export const notASchema = 42;
