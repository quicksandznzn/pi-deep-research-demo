import { Agent, type AgentTool } from "@earendil-works/pi-agent-core";
import { createModels } from "@earendil-works/pi-ai";
import { openaiProvider } from "@earendil-works/pi-ai/providers/openai";
import { deepseekProvider } from "@earendil-works/pi-ai/providers/deepseek";
import { Type } from "typebox";
import {
  FIX_CITATIONS_INSTRUCTION,
  FOLLOW_UP_PLAN_PROMPT,
  FOLLOW_UP_REPORT_PROMPT,
  PLAN_PROMPT,
  READ_TOOL_DESCRIPTION,
  REPORT_PROMPT,
  SEARCH_TOOL_DESCRIPTION,
  SYSTEM_PROMPT,
} from "./prompts.ts";
import * as tavily from "./tavily.ts";
import type { Research, ResearchEvent, Source } from "./types.ts";

export function validateReport(report: string, sources: Source[]) {
  const refs = [...report.matchAll(/\[S(\d+)\]/g)];
  if (
    !sources.length ||
    !refs.length ||
    refs.some((m) => !sources.some((s) => s.id === "S" + m[1]))
  )
    throw new Error(
      "Citation validation failed. The reading log is still available.",
    );
  return report;
}

export function researchTools(
  question: string,
  signal: AbortSignal,
  publish: (e: ResearchEvent) => void,
  client: Pick<typeof tavily, "search" | "extract"> = tavily,
  priorSources: Source[] = [],
) {
  const candidates = new Map<string, string>();
  const sources: Source[] = [...priorSources];
  let searches = 0;
  const output = (data: unknown) => ({
    content: [{ type: "text" as const, text: JSON.stringify(data) }],
    details: {},
  });
  const searchParams = Type.Object({
    query: Type.String({ minLength: 1, maxLength: 500 }),
  });
  const readParams = Type.Object({ url: Type.String() });
  const searchTool: AgentTool<typeof searchParams> = {
    name: "search_web",
    label: "Search the web",
    description: SEARCH_TOOL_DESCRIPTION,
    parameters: searchParams,
    async execute(_, { query }) {
      signal.throwIfAborted();
      if (++searches > 3)
        throw new Error("Search budget exhausted. Use pages already found.");
      publish({ step: "Searching · " + query });
      try {
        const hits = await client.search(query, signal);
        signal.throwIfAborted();
        for (const h of hits) candidates.set(h.url, h.title);
        return output(hits);
      } catch (e) {
        signal.throwIfAborted();
        publish({ step: "Search failed · " + query });
        throw e;
      }
    },
  };
  const readTool: AgentTool<typeof readParams> = {
    name: "read_source",
    label: "Read a source",
    description: READ_TOOL_DESCRIPTION,
    parameters: readParams,
    async execute(_, { url }) {
      signal.throwIfAborted();
      const title = candidates.get(url);
      if (!title) throw new Error("Choose a URL returned by search_web.");
      const prior = sources.find((s) => s.url === url);
      if (prior) return output(prior);
      publish({ step: "Reading · " + title });
      try {
        const excerpt = await client.extract(url, question, signal);
        signal.throwIfAborted();
        const source = { id: "S" + (sources.length + 1), title, url, excerpt };
        sources.push(source);
        publish({ source });
        return output(source);
      } catch (e) {
        signal.throwIfAborted();
        publish({ step: "Read failed · " + title });
        throw e;
      }
    },
  };
  return { tools: [searchTool, readTool] as const, sources };
}
export const research: Research = async (
  question,
  signal,
  publish,
  context,
) => {
  const models = createModels();
  const baseUrl = (
    process.env.OPENAI_BASE_URL || "https://api.openai.com/v1"
  ).replace(/\/+$/, "");
  const gateway = baseUrl !== "https://api.openai.com/v1";
  const modelId = process.env.OPENAI_MODEL || "gpt-4.1-mini";
  models.setProvider(gateway ? deepseekProvider() : openaiProvider());
  const template = gateway
    ? models.getModel("deepseek", "deepseek-flash")
    : models.getModel("openai", modelId);
  if (!template)
    throw new Error(
      "The configured model is missing from the Pi model catalog.",
    );
  const model = gateway
    ? {
        ...template,
        baseUrl,
        id: modelId,
        compat: modelId.toLowerCase().includes("deepseek")
          ? template.compat
          : { supportsStore: false },
        contextWindow: 262144,
        maxTokens: 8192,
      }
    : template;
  let turns = 0;
  const agent = new Agent({
    initialState: {
      model,
      systemPrompt: SYSTEM_PROMPT,
    },
    getApiKey: async () => process.env.OPENAI_API_KEY,
    streamFn: models.streamSimple.bind(models),
    toolExecution: "sequential",
    finishTurn: async () => (++turns >= 40 ? { action: "end" } : undefined),
  });
  let field: "plan" | "report" = "plan";
  const unsubscribe = agent.subscribe((event) => {
    if (signal.aborted) return;
    if (event.type === "message_start" && event.message.role === "assistant")
      publish({ field, delta: "", reset: true });
    if (
      event.type === "message_update" &&
      event.assistantMessageEvent.type === "text_delta"
    )
      publish({ field, delta: event.assistantMessageEvent.delta });
  });
  const abort = () => agent.abort();
  signal.throwIfAborted();
  signal.addEventListener("abort", abort, { once: true });
  async function ask(prompt: string) {
    signal.throwIfAborted();
    await agent.prompt(prompt);
    signal.throwIfAborted();
    const m = agent.state.messages.at(-1);
    if (m?.role !== "assistant" || m.stopReason !== "stop")
      throw new Error(
        "The model did not finish. Check the model settings and quota, or narrow the question.",
      );
    const result = m.content
      .flatMap((c) => (c.type === "text" ? [c.text] : []))
      .join("\n")
      .trim();
    if (!result) throw new Error("The model returned an empty response.");
    return result;
  }
  try {
    const priorTurns = context?.priorTurns.filter((t) => t.question) ?? [];
    const priorSources = context?.priorSources ?? [];
    const isFollowUp = priorTurns.length > 0;
    const initialPrompt = isFollowUp
      ? "This is a follow-up question in an ongoing research conversation.\n\n" +
        "Previous conversation:\n" +
        priorTurns
          .map(
            (t, i) =>
              `[Turn ${i + 1}]\nUser: ${t.question}\nAssistant: ${t.report ? t.report.slice(0, 4000) : "(no completed report)"}`,
          )
          .join("\n\n") +
        (priorSources.length
          ? "\n\nPreviously read sources (you may cite these IDs directly without re-reading):\n" +
            priorSources
              .map(
                (s) =>
                  `- [${s.id}] ${s.title} (${s.url})\n  Excerpt: ${s.excerpt.slice(0, 1000)}`,
              )
              .join("\n")
          : "") +
        "\n\nFollow-up question:\n" +
        question +
        "\n\n" +
        FOLLOW_UP_PLAN_PROMPT
      : PLAN_PROMPT + "\n" + question;
    const plan = await ask(initialPrompt);
    publish({ plan });
    const { tools, sources } = researchTools(
      question,
      signal,
      publish,
      tavily,
      priorSources,
    );
    agent.state.tools = [...tools];
    field = "report";
    const report = await ask(
      isFollowUp ? FOLLOW_UP_REPORT_PROMPT : REPORT_PROMPT,
    );
    try {
      return validateReport(report, sources);
    } catch (err) {
      if (!sources.length) throw err;
      const validIds = sources.map((s) => s.id);
      const validSet = new Set(validIds);
      const invalid = [
        ...new Set(
          [...report.matchAll(/\[S(\d+)\]/g)]
            .map((m) => "S" + m[1])
            .filter((id) => !validSet.has(id)),
        ),
      ];
      publish({ step: "Fixing citations" });
      agent.state.tools = [];
      const issue = invalid.length
        ? `Invalid source IDs: ${invalid.map((id) => `[${id}]`).join(", ")}.`
        : "The report has no valid citations.";
      const revised = await ask(
        `${issue} Valid source IDs from read_source are: ${validIds.join(", ")}. ${FIX_CITATIONS_INSTRUCTION}`,
      );
      return validateReport(revised, sources);
    }
  } finally {
    unsubscribe();
    signal.removeEventListener("abort", abort);
  }
};
