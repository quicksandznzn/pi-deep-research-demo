import { DatabaseSync } from "node:sqlite";
import { EventEmitter } from "node:events";
import { randomUUID } from "node:crypto";
import type { Research, ResearchContext, Run, Turn } from "./types.ts";

function ensureTurns(run: Run): Turn[] {
  if (!run.turns?.length) {
    run.turns = [
      {
        question: run.question,
        createdAt: run.createdAt,
        status: run.status,
        plan: run.plan,
        steps: [...run.steps],
        report: run.report,
        error: run.error,
      },
    ];
  }
  return run.turns;
}

export class Runs {
  private db: DatabaseSync;
  private active = new Map<string, { controller: AbortController; run: Run }>();
  events = new EventEmitter();
  constructor(
    path: string,
    private execute: Research,
  ) {
    this.db = new DatabaseSync(path);
    this.db.exec(
      "CREATE TABLE IF NOT EXISTS runs (id TEXT PRIMARY KEY, body TEXT NOT NULL)",
    );
    for (const { id } of this.db
      .prepare(
        "SELECT id FROM runs WHERE json_extract(body,'$.status')='running'",
      )
      .all()) {
      const run = this.get(String(id))!;
      run.status = "stopped";
      run.steps.push("The service restarted.");
      if (run.turns?.length) {
        const last = run.turns.at(-1)!;
        last.status = "stopped";
        last.steps.push("The service restarted.");
      }
      this.save(run);
    }
  }
  list() {
    return this.db
      .prepare(
        "SELECT id,json_extract(body,'$.question') question,json_extract(body,'$.status') status FROM runs ORDER BY rowid DESC",
      )
      .all() as Pick<Run, "id" | "question" | "status">[];
  }
  get(id: string): Run | undefined {
    const active = this.active.get(id);
    if (active) return active.run;
    const row = this.db.prepare("SELECT body FROM runs WHERE id=?").get(id);
    return row ? JSON.parse(String(row.body)) : undefined;
  }
  private persist(run: Run) {
    this.db
      .prepare(
        "INSERT INTO runs VALUES (?,?) ON CONFLICT(id) DO UPDATE SET body=excluded.body",
      )
      .run(run.id, JSON.stringify(run));
  }
  private save(run: Run) {
    this.persist(run);
    this.events.emit(run.id, run);
  }
  private startTurn(run: Run, turn: Turn, context?: ResearchContext) {
    const controller = new AbortController();
    this.active.set(run.id, { run, controller });
    let checkpoint = Date.now();
    this.save(run);
    const signal = AbortSignal.any([
      controller.signal,
      AbortSignal.timeout(300000),
    ]);
    void (async () => {
      try {
        const report = await this.execute(
          turn.question,
          signal,
          (event) => {
            signal.throwIfAborted();
            if ("field" in event) {
              const next = event.reset
                ? event.delta
                : turn[event.field] + event.delta;
              turn[event.field] = next;
              run[event.field] = next;
              if (Date.now() - checkpoint >= 1000) {
                this.persist(run);
                checkpoint = Date.now();
              }
              this.events.emit(run.id, run, event);
              return;
            }
            if ("plan" in event) {
              turn.plan = event.plan;
              run.plan = event.plan;
            } else if ("source" in event) {
              run.sources.push(event.source);
            } else {
              turn.steps.push(event.step);
              run.steps = turn.steps;
            }
            this.save(run);
          },
          context,
        );
        signal.throwIfAborted();
        turn.report = report;
        run.report = report;
        turn.status = "completed";
        run.status = "completed";
      } catch (e) {
        if (controller.signal.aborted) return;
        const message = signal.aborted
          ? "Research timed out. Collected sources are available below."
          : e instanceof Error
            ? e.message
            : "Research failed.";
        turn.status = "failed";
        run.status = "failed";
        turn.error = message;
        run.error = message;
      } finally {
        this.active.delete(run.id);
        if (!controller.signal.aborted) this.save(run);
      }
    })();
  }
  create(question: string) {
    const createdAt = new Date().toISOString();
    const turn: Turn = {
      question,
      createdAt,
      status: "running",
      plan: "",
      steps: [],
      report: "",
      error: "",
    };
    const run: Run = {
      id: randomUUID(),
      question,
      createdAt,
      status: "running",
      plan: "",
      steps: turn.steps,
      sources: [],
      report: "",
      error: "",
      turns: [turn],
    };
    this.startTurn(run, turn);
    return run;
  }
  followUp(id: string, question: string) {
    const run = this.get(id);
    if (!run || run.status === "running" || this.active.has(id))
      return undefined;
    const turns = ensureTurns(run);
    const context: ResearchContext = {
      priorTurns: turns.map((t) => ({
        question: t.question,
        report: t.report,
      })),
      priorSources: [...run.sources],
    };
    const turn: Turn = {
      question,
      createdAt: new Date().toISOString(),
      status: "running",
      plan: "",
      steps: [],
      report: "",
      error: "",
    };
    turns.push(turn);
    run.status = "running";
    run.plan = "";
    run.steps = turn.steps;
    run.report = "";
    run.error = "";
    this.startTurn(run, turn, context);
    return run;
  }
  stop(id: string) {
    const run = this.get(id);
    const control = this.active.get(id);
    if (run && control && run.status === "running") {
      control.controller.abort();
      run.status = "stopped";
      if (run.turns?.length) run.turns.at(-1)!.status = "stopped";
      this.save(run);
    }
    return run;
  }
}
