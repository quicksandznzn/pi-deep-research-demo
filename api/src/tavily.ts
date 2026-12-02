import { existsSync, readFileSync } from "node:fs";
import type { Source } from "./types.ts";
const credential = new URL("../.tavily-key", import.meta.url);
const key = existsSync(credential)
  ? readFileSync(credential, "utf8").trim()
  : "";
export const hasSearchKey = Boolean(key);
type Hit = { title: string; url: string; content: string };
async function request(endpoint: string, body: object, signal: AbortSignal) {
  const res = await fetch("https://api.tavily.com/" + endpoint, {
    method: "POST",
    signal: AbortSignal.any([signal, AbortSignal.timeout(35000)]),
    headers: {
      Authorization: "Bearer " + key,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
  if (!res.ok)
    throw new Error("Tavily request failed (HTTP " + res.status + ")");
  const data: unknown = await res.json();
  if (
    !data ||
    typeof data !== "object" ||
    !("results" in data) ||
    !Array.isArray(data.results)
  )
    throw new Error("Unexpected Tavily response format.");
  return data.results.filter(
    (v): v is Record<string, unknown> => !!v && typeof v === "object",
  );
}
export async function search(
  query: string,
  signal: AbortSignal,
): Promise<Hit[]> {
  const rows = await request("search", { query, max_results: 5 }, signal);
  return rows.flatMap(({ url, title, content }) =>
    typeof url === "string" &&
    /^https?:\/\//i.test(url) &&
    typeof title === "string"
      ? [
          {
            url,
            title,
            content: typeof content === "string" ? content.slice(0, 600) : "",
          },
        ]
      : [],
  );
}
export async function extract(
  url: string,
  question: string,
  signal: AbortSignal,
): Promise<Source["excerpt"]> {
  const rows = await request(
    "extract",
    { urls: [url], query: question, chunks_per_source: 3, format: "text" },
    signal,
  );
  const body = rows[0]?.raw_content;
  if (typeof body !== "string" || !body.trim())
    throw new Error("Could not extract page text.");
  return body.trim().slice(0, 6500);
}
