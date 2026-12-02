import test from "node:test";
import assert from "node:assert/strict";
import { request } from "./chat-api";
import { History } from "./chat-contracts";

test("An empty proxy response produces a useful error", async (t) => {
  const fetch = t.mock.method(globalThis, "fetch");
  for (const status of [502, 200]) {
    fetch.mock.mockImplementationOnce(async () => new Response("", { status }));
    await assert.rejects(
      request("/api/runs", History),
      status === 502 ? /HTTP 502/ : /incomplete data/,
    );
  }
});
