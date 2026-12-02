import { Type, type Static, type TSchema } from "typebox";
import Ajv from "ajv";
const ajv = new Ajv();
const status = Type.Union([
  Type.Literal("running"),
  Type.Literal("completed"),
  Type.Literal("stopped"),
  Type.Literal("failed"),
]);
const summary = { id: Type.String(), question: Type.String(), status };
export const History = Type.Array(Type.Object(summary));
const TurnSchema = Type.Object({
  question: Type.String(),
  createdAt: Type.String(),
  status,
  plan: Type.String(),
  steps: Type.Array(Type.String()),
  report: Type.String(),
  error: Type.String(),
});
export const Detail = Type.Object({
  ...summary,
  createdAt: Type.String(),
  plan: Type.String(),
  steps: Type.Array(Type.String()),
  sources: Type.Array(
    Type.Object({
      id: Type.String(),
      url: Type.String({ pattern: "^https?://" }),
      title: Type.String(),
      excerpt: Type.String(),
    }),
  ),
  report: Type.String(),
  error: Type.String(),
  turns: Type.Optional(Type.Array(TurnSchema)),
});
export const TextChange = Type.Object({
  field: Type.Union([Type.Literal("plan"), Type.Literal("report")]),
  delta: Type.String(),
  reset: Type.Optional(Type.Boolean()),
});
export type Turn = Static<typeof TurnSchema>;
export type Run = Static<typeof Detail>;
export function parse<S extends TSchema>(schema: S, data: unknown): Static<S> {
  if (!ajv.validate(schema, data))
    throw new Error("Unexpected response format from the research service.");
  return data as Static<S>;
}
