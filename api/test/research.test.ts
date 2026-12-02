import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { research, researchTools, validateReport } from "../src/research.ts";
import { Runs } from "../src/service.ts";
import { api } from "../src/http.ts";
import type { AddressInfo } from "node:net";
import type { Run } from "../src/types.ts";
import { fixtureFetch, question } from "./providers.ts";
test("HTTP research streams a cited report after three reads and survives reopening SQLite", async (t) => {
  const changes: { field: string; delta: string }[] = [];
  const client = globalThis.fetch;
  t.mock.method(globalThis, "fetch", fixtureFetch());
  const key = process.env.OPENAI_API_KEY;
  process.env.OPENAI_API_KEY = "test-only";
  t.after(() => {
    if (key === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = key;
  });
  const dir = mkdtempSync(join(tmpdir(), "research-test-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, "runs.db"),
    runs = new Runs(file, (q, s, publish) =>
      research(q, s, (event) => {
        if ("field" in event && event.delta) changes.push(event);
        publish(event);
      }),
    );
  const server = api(runs, () => []).listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const url =
    "http://127.0.0.1:" + (server.address() as AddressInfo).port + "/api/runs";
  const res = await client(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ question }),
  });
  assert.equal(res.status, 201);
  const { id } = (await res.json()) as Run;
  const events = await (
    await client(url + "/" + id + "/events", {
      signal: AbortSignal.timeout(15000),
    })
  ).text();
  const final = JSON.parse(events.trim().split("\n").at(-1)!.slice(6)) as Run;
  assert.equal(final.status, "completed", final.error);
  assert.equal(final.sources.length, 3);
  assert.match(
    changes
      .filter((e) => e.field === "plan")
      .map((e) => e.delta)
      .join(""),
    /manual/,
  );
  assert.match(
    changes
      .filter((e) => e.field === "report")
      .map((e) => e.delta)
      .join(""),
    /S3/,
  );
  assert.match(final.plan, /manual/);
  assert.match(final.report, /\[S3\]/);
  assert.deepEqual(new Runs(file, research).get(id), final);
});
test("Failed reads create no sources, searches respect the budget, and cancellation prevents external calls", async () => {
  let calls = 0;
  const c = new AbortController(),
    url = "https://example.org/";
  const {
    tools: [search, read],
    sources,
  } = researchTools(question, c.signal, () => {}, {
    search: async () => {
      calls++;
      return [{ url, title: "test", content: "" }];
    },
    extract: async () => {
      throw Error("Read failed");
    },
  });
  for (let i = 0; i < 3; i++)
    await search.execute("a", { query: "EV charger" });
  await assert.rejects(read.execute("a", { url }), /Read failed/);
  await assert.rejects(search.execute("a", { query: "EV charger" }), /budget/);
  c.abort();
  await assert.rejects(search.execute("a", { query: "EV charger" }), {
    name: "AbortError",
  });
  assert.equal(calls, 3);
  assert.deepEqual(sources, []);
  assert.throws(
    () =>
      validateReport("Evidence [S9]", [
        { id: "S1", title: "", url, excerpt: "Original text" },
      ]),
    /validation/,
  );
});
test("Stopping preserves sources and drafts even if a result arrives later", async () => {
  const runs = new Runs(":memory:", async (_, signal, publish) => {
    publish({
      source: {
        id: "S1",
        url: "https://example.org/",
        title: "Source",
        excerpt: "Excerpt",
      },
    });
    publish({ field: "report", delta: "Partial draft" });
    await once(signal, "abort");
    return "Late report";
  });
  const { id } = runs.create(question);
  runs.stop(id);
  await new Promise((r) => setImmediate(r));
  assert.equal(runs.get(id)?.status, "stopped");
  assert.equal(runs.get(id)?.sources.length, 1);
  assert.equal(runs.get(id)?.report, "Partial draft");
});
test("Invalid citations trigger a repair turn and succeed when fixed", async (t) => {
  t.mock.method(
    globalThis,
    "fetch",
    fixtureFetch({ invalidFirstReport: true }),
  );
  const key = process.env.OPENAI_API_KEY;
  process.env.OPENAI_API_KEY = "test-only";
  t.after(() => {
    if (key === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = key;
  });
  const steps: string[] = [];
  const report = await research(
    question,
    AbortSignal.timeout(15000),
    (event) => {
      if ("step" in event) steps.push(event.step);
    },
  );
  assert.match(report, /\[S3\]/);
  assert.doesNotMatch(report, /\[S9\]/);
  assert.ok(steps.includes("Fixing citations"));
});
test("Follow-up turn receives prior context, accumulates sources, and persists across SQLite reopen", async (t) => {
  const seenContexts: { priorTurns: number; priorSources: number }[] = [];
  const dir = mkdtempSync(join(tmpdir(), "research-multiturn-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, "runs.db");
  const runs = new Runs(file, async (q, _signal, publish, context) => {
    seenContexts.push({
      priorTurns: context?.priorTurns.length ?? 0,
      priorSources: context?.priorSources.length ?? 0,
    });
    const nextId = "S" + ((context?.priorSources.length ?? 0) + 1);
    publish({ plan: "Plan for " + q });
    publish({ step: "Reading · " + nextId });
    publish({
      source: {
        id: nextId,
        title: "Source " + nextId,
        url: "https://example.org/" + nextId,
        excerpt: "Excerpt " + nextId,
      },
    });
    return `Report for ${q} [${nextId}]`;
  });
  const server = api(runs, () => []).listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const base =
    "http://127.0.0.1:" + (server.address() as AddressInfo).port + "/api/runs";
  const res1 = await fetch(base, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ question: "First question" }),
  });
  assert.equal(res1.status, 201);
  const { id } = (await res1.json()) as Run;
  const events1 = await (await fetch(base + "/" + id + "/events")).text();
  const afterTurn1 = JSON.parse(
    events1.trim().split("\n").at(-1)!.slice(6),
  ) as Run;
  assert.equal(afterTurn1.status, "completed");
  assert.equal(afterTurn1.turns?.length, 1);

  const res2 = await fetch(base + "/" + id + "/follow-up", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ question: "Follow-up question" }),
  });
  assert.equal(res2.status, 200);
  const events2 = await (await fetch(base + "/" + id + "/events")).text();
  const afterTurn2 = JSON.parse(
    events2.trim().split("\n").at(-1)!.slice(6),
  ) as Run;
  assert.equal(afterTurn2.status, "completed");
  assert.equal(afterTurn2.turns?.length, 2);
  assert.equal(afterTurn2.turns?.[0].question, "First question");
  assert.equal(afterTurn2.turns?.[0].report, "Report for First question [S1]");
  assert.equal(afterTurn2.turns?.[1].question, "Follow-up question");
  assert.equal(
    afterTurn2.turns?.[1].report,
    "Report for Follow-up question [S2]",
  );
  assert.equal(afterTurn2.sources.length, 2);
  assert.deepEqual(seenContexts, [
    { priorTurns: 0, priorSources: 0 },
    { priorTurns: 1, priorSources: 1 },
  ]);
  assert.deepEqual(new Runs(file, research).get(id), afterTurn2);
});
