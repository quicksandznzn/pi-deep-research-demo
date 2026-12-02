import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from "node:http";
import type { Runs } from "./service.ts";
import type { Run, TextChange } from "./types.ts";
function json(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, {
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
  });
  res.end(JSON.stringify(body));
}
async function readQuestion(
  req: IncomingMessage,
  res: ServerResponse,
  missing: () => string[],
): Promise<string | undefined> {
  const chunks: Buffer[] = [];
  let bytes = 0;
  for await (const chunk of req) {
    bytes += chunk.length;
    if (bytes > 16000) {
      json(res, 413, { error: "The question is too long." });
      return undefined;
    }
    chunks.push(chunk);
  }
  let question;
  try {
    question = JSON.parse(Buffer.concat(chunks).toString()).question;
  } catch {
    json(res, 400, { error: "Invalid JSON." });
    return undefined;
  }
  if (
    typeof question !== "string" ||
    !question.trim() ||
    question.length > 2000
  ) {
    json(res, 400, {
      error: "Enter a question between 1 and 2,000 characters.",
    });
    return undefined;
  }
  const keys = missing();
  if (keys.length) {
    json(res, 503, {
      error: "Set " + keys.join(", ") + " and restart the service.",
    });
    return undefined;
  }
  return question.trim();
}
export function api(runs: Runs, missing: () => string[]) {
  return createServer(async (req, res) => {
    try {
      const path = req.url?.split("?")[0];
      const host = req.headers.host?.split(":")[0];
      if (!["127.0.0.1", "localhost"].includes(host ?? ""))
        return json(res, 403, { error: "Only local requests are allowed." });
      if (req.method === "POST") {
        if (
          req.headers.origin &&
          !["127.0.0.1", "localhost"].includes(
            new URL(req.headers.origin).hostname,
          )
        )
          return json(res, 403, { error: "Invalid request origin." });
        if (req.headers["content-type"]?.split(";")[0] !== "application/json")
          return json(res, 415, { error: "Expected a JSON request." });
      }
      if (path === "/api/runs" && req.method === "GET")
        return json(res, 200, runs.list());
      if (path === "/api/runs" && req.method === "POST") {
        const question = await readQuestion(req, res, missing);
        if (!question) return;
        return json(res, 201, runs.create(question));
      }
      const match = path?.match(
        /^\/api\/runs\/([\w-]+)(?:\/(events|stop|follow-up))?$/,
      );
      if (!match) return json(res, 404, { error: "Endpoint not found." });
      const [, id, action] = match,
        run = runs.get(id);
      if (!run) return json(res, 404, { error: "Research run not found." });
      if (req.method === "POST" && action === "stop")
        return json(res, 200, runs.stop(id));
      if (req.method === "POST" && action === "follow-up") {
        if (run.status === "running")
          return json(res, 409, {
            error: "Wait for the current turn to finish or stop it first.",
          });
        const question = await readQuestion(req, res, missing);
        if (!question) return;
        const updated = runs.followUp(id, question);
        if (!updated)
          return json(res, 409, {
            error: "Wait for the current turn to finish or stop it first.",
          });
        return json(res, 200, updated);
      }
      if (req.method === "GET" && !action) return json(res, 200, run);
      if (req.method === "GET" && action === "events") {
        res.writeHead(200, {
          "Content-Type": "text/event-stream",
          "Cache-Control": "no-cache",
          "X-Accel-Buffering": "no",
        });
        const send = (state: Run, change?: TextChange) => {
          if (change) {
            res.write("event: text\ndata: " + JSON.stringify(change) + "\n\n");
            return;
          }
          res.write("data: " + JSON.stringify(state) + "\n\n");
          if (state.status !== "running") res.end();
        };
        const heartbeat = setInterval(() => res.write(": ping\n\n"), 15000);
        res.on("close", () => {
          runs.events.off(id, send);
          clearInterval(heartbeat);
        });
        runs.events.on(id, send);
        send(run);
        return;
      }
      json(res, 405, { error: "Method not allowed." });
    } catch {
      if (!res.headersSent) json(res, 500, { error: "Local service error." });
      else res.end();
    }
  });
}
