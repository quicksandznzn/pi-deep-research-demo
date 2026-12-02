import { type TSchema } from "typebox";
import { parse } from "./chat-contracts";
export async function request<S extends TSchema>(
  url: string,
  schema: S,
  body?: object,
) {
  const response = await fetch(
    url,
    body
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }
      : {},
  );
  let data;
  try {
    data = await response.json();
  } catch {
    throw new Error(
      response.ok
        ? "The research service returned incomplete data. Try again."
        : `The research service is unavailable (HTTP ${response.status}). Try again.`,
    );
  }
  if (!response.ok) throw new Error(data?.error || "Request failed.");
  return parse(schema, data);
}
