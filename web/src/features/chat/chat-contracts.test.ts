import test from "node:test";
import assert from "node:assert/strict";
import { parse, Detail } from "./chat-contracts";
test("Reject unsafe source links", () => {
  const run = {
    id: "a",
    question: "Question",
    createdAt: "",
    status: "completed",
    plan: "",
    steps: [],
    sources: [
      {
        id: "S1",
        url: "https://example.org",
        title: "Test",
        excerpt: "Excerpt",
      },
    ],
    report: "[S1]",
    error: "",
  };
  assert.equal(parse(Detail, run).sources.length, 1);
  run.sources[0].url = "javascript:alert(1)";
  assert.throws(() => parse(Detail, run));
});
