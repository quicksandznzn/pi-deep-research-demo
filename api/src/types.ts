export type Source = {
  id: string;
  title: string;
  url: string;
  excerpt: string;
};
export type RunStatus = "running" | "completed" | "stopped" | "failed";
export type Turn = {
  question: string;
  createdAt: string;
  status: RunStatus;
  plan: string;
  steps: string[];
  report: string;
  error: string;
};
export type Run = {
  id: string;
  question: string;
  createdAt: string;
  status: RunStatus;
  plan: string;
  steps: string[];
  sources: Source[];
  report: string;
  error: string;
  turns?: Turn[];
};
export type ResearchContext = {
  priorTurns: Pick<Turn, "question" | "report">[];
  priorSources: Source[];
};
export type TextChange = {
  field: "plan" | "report";
  delta: string;
  reset?: boolean;
};
export type ResearchEvent =
  TextChange | { plan: string } | { step: string } | { source: Source };
export type Research = (
  question: string,
  signal: AbortSignal,
  publish: (event: ResearchEvent) => void,
  context?: ResearchContext,
) => Promise<string>;
