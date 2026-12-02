import { mkdirSync } from "node:fs";
import { hasSearchKey } from "./tavily.ts";
import { research } from "./research.ts";
import { Runs } from "./service.ts";
import { api } from "./http.ts";
mkdirSync("data", { recursive: true });
const runs = new Runs("data/research.sqlite", research);
api(runs, () =>
  [
    !process.env.OPENAI_API_KEY?.trim() && "OPENAI_API_KEY in api/.env",
    !hasSearchKey && "the Tavily key in api/.tavily-key",
  ].filter((item): item is string => typeof item === "string"),
).listen(4318, "127.0.0.1", () =>
  console.log("Research API http://127.0.0.1:4318"),
);
