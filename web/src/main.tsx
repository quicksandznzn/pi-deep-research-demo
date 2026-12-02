import { memo, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  ArrowUpRight,
  X,
  FileText,
  Plus,
  Search,
  Layers3,
  ArrowUp,
  PanelLeft,
  LibraryBig,
  Telescope,
  Square,
  ChevronRight,
  PanelLeftClose,
} from "lucide-react";
import { Button } from "./components/ui/button";
import {
  Artifact,
  ArtifactHeader,
  ArtifactContent,
  ArtifactTitle,
} from "./components/ai-elements/artifact";
import { renderMarkdown } from "./lib/markdown";
import {
  Detail,
  History,
  TextChange,
  parse,
  type Run,
  type Turn,
} from "./features/chat/chat-contracts";
import { request } from "./features/chat/chat-api";
import "./styles/theme.css";
import "./styles/app.css";
const labels = {
  running: "In progress",
  completed: "Completed",
  failed: "Failed",
  stopped: "Stopped",
};
const example =
  "Compare the installation requirements for three home EV chargers in mainland China. Prioritize manufacturer documentation.";
const Markdown = memo(function Markdown({ text }: { text: string }) {
  return (
    <div
      className="markdown"
      dangerouslySetInnerHTML={{ __html: renderMarkdown(text) }}
    />
  );
});
function App() {
  const [history, setHistory] = useState<
    Pick<Run, "id" | "status" | "question">[]
  >([]);
  const [id, setId] = useState<string | null>(
    localStorage.getItem("research-id"),
  );
  const [run, setRun] = useState<Run | null>(null),
    [draft, setDraft] = useState(""),
    [followUpDraft, setFollowUpDraft] = useState(""),
    [streamKey, setStreamKey] = useState(0),
    [error, setError] = useState("");
  const [busy, setBusy] = useState(false),
    [connection, setConnection] = useState("");
  const [menu, setMenu] = useState(false);
  const [compact, setCompact] = useState(false);
  const drawer = useRef<HTMLDialogElement>(null);
  function showSources(source?: string) {
    const panel = drawer.current;
    if (!panel) return;
    panel.showModal();
    const section = source ? document.getElementById("source-" + source) : null;
    if (section) section.focus();
    else panel.scrollTop = 0;
  }
  const input = useRef<HTMLTextAreaElement>(null);
  const stickToBottom = useRef(true);
  useEffect(() => {
    const onScroll = () => {
      const gap =
        document.documentElement.scrollHeight -
        window.scrollY -
        window.innerHeight;
      stickToBottom.current = gap < 120;
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);
  function select(next: string | null) {
    setMenu(false);
    if (next === id) return;
    stickToBottom.current = true;
    setError("");
    setConnection("");
    setFollowUpDraft("");
    setRun(null);
    setId(next);
    if (next) localStorage.setItem("research-id", next);
    else localStorage.removeItem("research-id");
  }
  useEffect(() => {
    let active = true;
    request("/api/runs", History)
      .then((h) => {
        if (active) setHistory(h);
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [id]);
  useEffect(() => {
    if (!id) return;
    let active = true,
      stream: EventSource | undefined;
    let reconnect: ReturnType<typeof setTimeout> | undefined;
    function update(r: Run) {
      if (!active) return;
      setRun(r);
      setConnection("");
      setHistory((h) => {
        const item = { id: r.id, question: r.question, status: r.status };
        return h.some((x) => x.id === r.id)
          ? h.map((x) => (x.id === r.id ? item : x))
          : [item, ...h];
      });
      if (r.status !== "running") stream?.close();
    }
    function connect() {
      stream = new EventSource("/api/runs/" + id + "/events");
      stream.addEventListener("text", (e) => {
        if (!active) return;
        try {
          const change = parse(TextChange, JSON.parse(e.data));
          setRun((prev) => {
            if (!prev) return prev;
            const nextVal = change.reset
              ? change.delta
              : prev[change.field] + change.delta;
            const turns = prev.turns?.length
              ? prev.turns.map((t, i) =>
                  i === prev.turns!.length - 1
                    ? { ...t, [change.field]: nextVal }
                    : t,
                )
              : prev.turns;
            return { ...prev, [change.field]: nextVal, turns };
          });
        } catch {
          stream?.close();
          setError("Could not load research progress. Refresh the page.");
        }
      });
      stream.onmessage = (e) => {
        try {
          update(parse(Detail, JSON.parse(e.data)));
        } catch {
          stream?.close();
          setError("Could not load research progress. Refresh the page.");
        }
      };
      stream.onerror = () => {
        if (!active) return;
        setConnection("Reconnecting to the research service…");
        stream?.close();
        reconnect = setTimeout(connect, 1500);
      };
    }
    request("/api/runs/" + id, Detail)
      .then((r) => {
        if (!active) return;
        update(r);
        if (r.status !== "running") return;
        connect();
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
      clearTimeout(reconnect);
      stream?.close();
    };
  }, [id, streamKey]);
  async function start(e: React.FormEvent) {
    e.preventDefault();
    if (!draft.trim() || busy) return;
    setBusy(true);
    setError("");
    try {
      const r = await request("/api/runs", Detail, { question: draft.trim() });
      select(r.id);
      setDraft("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not start research.");
    } finally {
      setBusy(false);
    }
  }
  async function stop() {
    setBusy(true);
    try {
      await request("/api/runs/" + id + "/stop", Detail, {});
    } catch {
      setError("Could not stop research. Try again.");
    } finally {
      setBusy(false);
    }
  }
  const running = run?.status === "running";
  async function sendFollowUp(e: React.FormEvent) {
    e.preventDefault();
    if (!id || !followUpDraft.trim() || busy || running) return;
    setBusy(true);
    setError("");
    try {
      const updated = await request("/api/runs/" + id + "/follow-up", Detail, {
        question: followUpDraft.trim(),
      });
      stickToBottom.current = true;
      setRun(updated);
      setFollowUpDraft("");
      setStreamKey((k) => k + 1);
      requestAnimationFrame(() =>
        window.scrollTo({
          top: document.documentElement.scrollHeight,
          behavior: "smooth",
        }),
      );
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Could not send follow-up question.",
      );
    } finally {
      setBusy(false);
    }
  }
  const turns: Turn[] = run
    ? run.turns?.length
      ? run.turns
      : [
          {
            question: run.question,
            createdAt: run.createdAt,
            status: run.status,
            plan: run.plan,
            steps: run.steps,
            report: run.report,
            error: run.error,
          },
        ]
    : [];
  useEffect(() => {
    if (!run || !stickToBottom.current) return;
    if (running || turns.length > 1) {
      window.scrollTo({
        top: document.documentElement.scrollHeight,
        behavior: "auto",
      });
    }
  }, [run?.id, running, turns.length, run?.plan, run?.steps.length, run?.report]);
  function fill(value: string) {
    setDraft(value);
    input.current?.focus();
  }
  return (
    <div className={compact ? "shell compact" : "shell"}>
      <nav aria-label="Research navigation">
        <div className="brand">
          <span className="mark">
            <Layers3 />
          </span>
          <span className="wordmark">Pi Research</span>
          <button
            className="rail-toggle icon"
            aria-label={compact ? "Expand sidebar" : "Collapse sidebar"}
            onClick={() => setCompact(!compact)}
          >
            {compact ? <PanelLeft size={18} /> : <PanelLeftClose size={18} />}
          </button>
          <button
            className="menu"
            aria-expanded={menu}
            aria-controls="library"
            aria-label="Research history"
            onClick={() => setMenu(!menu)}
          >
            <PanelLeft size={20} />
          </button>
        </div>
        <div id="library" className={menu ? "library open" : "library"}>
          <Button
            className="new"
            aria-label="New research"
            title="New research"
            disabled={busy}
            onClick={() => {
              select(null);
              requestAnimationFrame(() => input.current?.focus());
            }}
          >
            <Plus size={17} />
            <span>New research</span>
          </Button>
          <h2>
            <LibraryBig size={14} /> Research history
          </h2>
          {!history.length && <small>No research yet</small>}
          {history.map((h) => (
            <button
              key={h.id}
              disabled={busy}
              className="history"
              aria-current={id === h.id ? "page" : undefined}
              onClick={() => select(h.id)}
            >
              <span>{h.question}</span>
              <small>{labels[h.status]}</small>
            </button>
          ))}
        </div>
      </nav>
      <main>
        {!id ? (
          <section className="composer">
            <h1>
              <label htmlFor="question">What would you like to research?</label>
            </h1>
            <form onSubmit={start}>
              <textarea
                ref={input}
                id="question"
                rows={3}
                maxLength={2000}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                placeholder="Ask a question. Include a region, time frame, or preferred sources…"
                onKeyDown={(e) => {
                  if (
                    e.key === "Enter" &&
                    !e.shiftKey &&
                    !e.nativeEvent.isComposing
                  ) {
                    e.preventDefault();
                    e.currentTarget.form?.requestSubmit();
                  }
                }}
              />
              <div className="submit">
                <span>
                  <Telescope size={17} /> Deep research
                </span>
                <Button type="submit" disabled={busy || !draft.trim()}>
                  {busy ? "Starting…" : "Start research"}
                  <ArrowUp size={16} />
                </Button>
              </div>
            </form>
            <div className="examples">
              {[
                ["Compare home EV charger requirements", example],
                [
                  "Explore concurrent writes in SQLite",
                  "Use the official SQLite documentation to explain concurrent write limits in WAL mode and when to use it.",
                ],
              ].map(([label, q]) => (
                <button key={q} onClick={() => fill(q)}>
                  <Search size={15} />
                  {label}
                  <ArrowUpRight size={14} />
                </button>
              ))}
            </div>
          </section>
        ) : run ? (
          <article className="workspace" key={run.id}>
            {turns.map((turn, idx) => {
              const turnRunning = turn.status === "running";
              return (
                <section className="turn" key={idx}>
                  <header className="run-head">
                    <div className="meta">
                      <span className={"state " + turn.status} role="status">
                        {labels[turn.status]}
                      </span>
                      <time dateTime={turn.createdAt}>
                        {new Date(turn.createdAt).toLocaleDateString("en-US")}
                      </time>
                    </div>
                    {idx === 0 ? (
                      <h1>{turn.question}</h1>
                    ) : (
                      <h2 className="turn-question">{turn.question}</h2>
                    )}
                  </header>
                  <div className="columns">
                    <details className="progress">
                      <summary>
                        <Telescope size={17} />
                        <span className="latest-step">
                          {turnRunning && turn.report
                            ? "Writing the report…"
                            : turn.steps.at(-1) ||
                              turn.plan.trimEnd().split("\n").at(-1) ||
                              (turnRunning
                                ? "Preparing the plan…"
                                : "No activity yet")}
                        </span>
                        <strong>Activity</strong>
                        <small>
                          {turn.steps.length}{" "}
                          {turn.steps.length === 1 ? "step" : "steps"}
                        </small>
                        <ChevronRight size={15} />
                      </summary>
                      <div className="timeline">
                        <section>
                          <h3>Research plan</h3>
                          {turn.plan ? (
                            <Markdown text={turn.plan} />
                          ) : (
                            <p>
                              {turnRunning
                                ? "Preparing the plan…"
                                : "No plan available."}
                            </p>
                          )}
                        </section>
                        <section>
                          <h3>Search and reading log</h3>
                          {turn.steps.length ? (
                            <ol>
                              {turn.steps.map((s, i) => (
                                <li key={i}>{s}</li>
                              ))}
                            </ol>
                          ) : (
                            <p>
                              {turnRunning
                                ? "Waiting to search…"
                                : "No searches recorded."}
                            </p>
                          )}
                        </section>
                      </div>
                    </details>
                    {turn.error && <p role="alert">{turn.error}</p>}
                    <Artifact className="document">
                      <ArtifactHeader className="doc-head">
                        <ArtifactTitle>
                          <FileText size={18} />
                          Research report
                        </ArtifactTitle>
                        <button
                          type="button"
                          className="sources-button"
                          aria-haspopup="dialog"
                          disabled={!run.sources.length}
                          onClick={() => showSources()}
                        >
                          <LibraryBig size={15} />
                          Sources ({run.sources.length})
                        </button>
                        <small>
                          {turn.report
                            ? turnRunning
                              ? "Writing"
                              : turn.status === "completed"
                                ? "Final"
                                : "Partial draft"
                            : "Pending"}
                        </small>
                      </ArtifactHeader>
                      <ArtifactContent
                        className="doc-body"
                        onClick={(event) => {
                          const link = (
                            event.target as HTMLElement
                          ).closest<HTMLAnchorElement>('a[href^="#source-"]');
                          if (!link) return;
                          event.preventDefault();
                          showSources(link.hash.slice(8));
                        }}
                      >
                        {turn.report ? (
                          <Markdown
                            text={turn.report.replace(
                              /\[(S\d+)\]/g,
                              (match, k) =>
                                run.sources.some((s) => s.id === k)
                                  ? "[" + k + "](#source-" + k + ")"
                                  : match,
                            )}
                          />
                        ) : (
                          <p className="placeholder">
                            {turnRunning
                              ? "The report will appear here as it is written."
                              : "There is no report for this run."}
                          </p>
                        )}
                      </ArtifactContent>
                    </Artifact>
                  </div>
                </section>
              );
            })}
            <section className="followup-composer">
              <form onSubmit={sendFollowUp}>
                <textarea
                  id="followup-question"
                  aria-label="Follow-up question"
                  rows={2}
                  maxLength={2000}
                  value={followUpDraft}
                  onChange={(e) => setFollowUpDraft(e.target.value)}
                  placeholder={
                    running
                      ? "Researching… type your next question or stop"
                      : "Ask a follow-up question…"
                  }
                  onKeyDown={(e) => {
                    if (
                      e.key === "Enter" &&
                      !e.shiftKey &&
                      !e.nativeEvent.isComposing
                    ) {
                      e.preventDefault();
                      if (!running) e.currentTarget.form?.requestSubmit();
                    }
                  }}
                />
                <div className="submit">
                  <span>
                    <Telescope size={17} /> Follow-up research
                  </span>
                  {running ? (
                    <Button
                      type="button"
                      className="stop-action"
                      aria-label="Stop research"
                      disabled={busy}
                      onClick={stop}
                    >
                      <Square size={12} fill="currentColor" />
                      Stop
                    </Button>
                  ) : (
                    <Button
                      type="submit"
                      disabled={busy || !followUpDraft.trim()}
                    >
                      {busy ? "Starting…" : "Ask follow-up"}
                      <ArrowUp size={16} />
                    </Button>
                  )}
                </div>
              </form>
            </section>
            <dialog
              ref={drawer}
              className="drawer"
              aria-labelledby="drawer-title"
              onClick={(e) => {
                if (
                  e.target === e.currentTarget &&
                  e.clientX < e.currentTarget.getBoundingClientRect().left
                )
                  e.currentTarget.close();
              }}
            >
              <header>
                <h2 id="drawer-title">
                  Sources <small>{run.sources.length}</small>
                </h2>
                <button
                  className="icon"
                  aria-label="Close sources"
                  onClick={() => drawer.current?.close()}
                >
                  <X size={19} />
                </button>
              </header>
              {run.sources.map((s) => (
                <section
                  className="source"
                  id={"source-" + s.id}
                  tabIndex={-1}
                  key={s.id}
                >
                  <a href={s.url} target="_blank" rel="noreferrer">
                    <b>{s.id}</b>
                    {s.title}
                    <ArrowUpRight size={14} />
                  </a>
                  <blockquote>{s.excerpt}</blockquote>
                </section>
              ))}
            </dialog>
          </article>
        ) : error ? (
          <Button
            className="reload"
            variant="outline"
            onClick={() => window.location.reload()}
          >
            Reload
          </Button>
        ) : (
          <p className="notice">Loading research…</p>
        )}
        {error && (
          <p className="notice" role="alert">
            {error}
          </p>
        )}
        {connection && (
          <p className="notice" role="status">
            {connection}
          </p>
        )}
      </main>
    </div>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
