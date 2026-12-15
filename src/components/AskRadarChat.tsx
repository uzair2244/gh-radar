"use client";

import { FormEvent, useEffect, useRef, useState } from "react";

type RepoResult = {
  repoId: number;
  fullName: string;
  score: number;
  rank?: number;
  language: string;
  stars: number;
  forks: number | null;
  topics: string[];
  createdAt: string | null;
  description: string;
  growthStars: number | null;
  url: string;
};

type PlanLayer = {
  name: string;
  purpose: string;
  why: string;
  pick: RepoResult;
  alternatives: RepoResult[];
};

type Plan = {
  title: string;
  layers: PlanLayer[];
  buildOrder: string[];
  risks: string[];
  nextSteps: string[];
  provider?: string;
  cached?: boolean;
};

type Message = {
  id: number;
  role: "user" | "radar";
  text: string;
  results?: RepoResult[];
  plan?: Plan;
  error?: boolean;
  retryQuery?: string;
};

const SUGGESTIONS = [
  "I want to build an AI invoicing app for freelancers",
  "I want to build a habit tracker with social challenges",
  "I want to build a local marketplace for handmade goods",
  "I want to build a podcast clip editor with AI captions",
];

const FOLLOW_UPS = ["Make it cheaper", "Python only", "Add payments", "Mobile first"];
const STAGES = [
  "Understanding your idea",
  "Scanning every available repository",
  "Assembling your stack",
];

function formatStars(value: number) {
  return value >= 1000 ? `${(value / 1000).toFixed(value >= 10000 ? 0 : 1)}k` : `${value}`;
}

function RadarMark({ small = false }: { small?: boolean }) {
  return (
    <span className={small ? "ask-radar-mark ask-radar-mark-small" : "ask-radar-mark"} aria-hidden="true">
      <span className="ask-radar-ring ask-radar-ring-one" />
      <span className="ask-radar-ring ask-radar-ring-two" />
      <span className="ask-radar-sweep" />
      <span className="ask-radar-core" />
      <span className="ask-radar-blip ask-radar-blip-one" />
      <span className="ask-radar-blip ask-radar-blip-two" />
    </span>
  );
}

export function AskRadarChat({ autoOpen = false }: { autoOpen?: boolean }) {
  const [phase, setPhase] = useState<"closed" | "opening" | "open" | "closing">("closed");
  const [origin, setOrigin] = useState({ x: "92%", y: "92%" });
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [stage, setStage] = useState(0);
  const [copiedId, setCopiedId] = useState<number | null>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const messageRefs = useRef(new Map<number, HTMLElement>());
  const idRef = useRef(1);

  const visible = phase !== "closed";

  function openChat() {
    const rect = buttonRef.current?.getBoundingClientRect();
    if (rect) {
      setOrigin({
        x: `${rect.left + rect.width / 2}px`,
        y: `${rect.top + rect.height / 2}px`,
      });
    }
    document.body.classList.add("ask-radar-lock");
    setPhase("opening");
    window.setTimeout(() => {
      setPhase("open");
      inputRef.current?.focus();
    }, 760);
  }

  function closeChat() {
    setPhase("closing");
    window.setTimeout(() => {
      setPhase("closed");
      document.body.classList.remove("ask-radar-lock");
      buttonRef.current?.focus();
    }, 620);
  }

  useEffect(() => {
    if (autoOpen) openChat();
    // Runs once when the lazy shell hands over after a click.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoOpen]);

  useEffect(() => {
    if (!loading) return;
    setStage(0);
    const timers = [
      window.setTimeout(() => setStage(1), 2600),
      window.setTimeout(() => setStage(2), 8200),
    ];
    return () => timers.forEach((timer) => window.clearTimeout(timer));
  }, [loading]);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape" && phase === "open") closeChat();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [phase]);

  useEffect(() => {
    const last = messages[messages.length - 1];
    if (last?.role === "radar") {
      // Land on the start of the answer, not the bottom of a long blueprint.
      messageRefs.current
        .get(last.id)
        ?.scrollIntoView({ behavior: "smooth", block: "start" });
    } else if (loading) {
      scrollRef.current?.scrollTo({
        top: scrollRef.current.scrollHeight,
        behavior: "smooth",
      });
    }
  }, [messages, loading]);

  async function ask(queryText: string) {
    const query = queryText.trim();
    if (!query || loading) return;
    setInput("");
    setLoading(true);
    setMessages((current) => [
      ...current,
      { id: idRef.current++, role: "user", text: query },
    ]);
    const history = messages.slice(-6).map((message) => ({
      role: message.role,
      text: message.plan
        ? `${message.plan.title}. Layers: ${message.plan.layers
            .map((layer) => `${layer.name} using ${layer.pick.fullName}`)
            .join(", ")}`
        : message.text,
    }));
    try {
      const response = await fetch("/api/ask", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ idea: query, history }),
      });
      const data = (await response.json()) as {
        answer?: string;
        title?: string;
        layers?: PlanLayer[];
        buildOrder?: string[];
        risks?: string[];
        nextSteps?: string[];
        provider?: string;
        cached?: boolean;
        results?: RepoResult[];
        error?: string;
      };
      if (!response.ok) throw new Error(data.error || "The planner lost signal. Retry in a moment.");
      const plan: Plan | undefined =
        data.layers && data.layers.length > 0
          ? {
              title: data.title || "Your stack blueprint",
              layers: data.layers,
              buildOrder: data.buildOrder || [],
              risks: data.risks || [],
              nextSteps: data.nextSteps || [],
              provider: data.provider,
              cached: data.cached,
            }
          : undefined;
      setMessages((current) => [
        ...current,
        {
          id: idRef.current++,
          role: "radar",
          text: data.answer || "Blueprint ready.",
          results: data.results || [],
          plan,
        },
      ]);
    } catch (error) {
      setMessages((current) => [
        ...current,
        {
          id: idRef.current++,
          role: "radar",
          text: error instanceof Error ? error.message : "The scan lost signal. Retry in a moment.",
          error: true,
          retryQuery: query,
        },
      ]);
    } finally {
      setLoading(false);
      window.setTimeout(() => inputRef.current?.focus(), 60);
    }
  }

  async function copyStack(message: Message) {
    if (!message.plan) return;
    const lines = [
      message.plan.title,
      message.text,
      "",
      ...message.plan.layers.map(
        (layer) => `${layer.name}: ${layer.pick.fullName} (${layer.pick.url})`,
      ),
      "",
      "Build order",
      ...message.plan.buildOrder.map((step, index) => `${index + 1}. ${step}`),
    ];
    try {
      await navigator.clipboard.writeText(lines.join("\n"));
      setCopiedId(message.id);
      window.setTimeout(() => setCopiedId(null), 2200);
    } catch {
      setCopiedId(null);
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    void ask(input);
  }

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        className="ask-radar-button"
        aria-label="Open Ask GH Radar chat"
        aria-haspopup="dialog"
        onClick={openChat}
      >
        <RadarMark small />
        <span>Ask Radar</span>
      </button>

      {visible && (
        <section
          className={`ask-radar-screen ask-radar-${phase}`}
          style={{ "--ask-x": origin.x, "--ask-y": origin.y } as React.CSSProperties}
          role="dialog"
          aria-modal="true"
          aria-label="Ask GH Radar"
        >
          <div className="ask-radar-field" aria-hidden="true">
            <span className="ask-field-ring ask-field-ring-one" />
            <span className="ask-field-ring ask-field-ring-two" />
            <span className="ask-field-ring ask-field-ring-three" />
            <span className="ask-field-sweep" />
            <span className="ask-field-cross ask-field-cross-x" />
            <span className="ask-field-cross ask-field-cross-y" />
            {Array.from({ length: 18 }).map((_, index) => (
              <i key={index} style={{ "--i": index } as React.CSSProperties} />
            ))}
          </div>

          <header className="ask-radar-header">
            <div className="ask-radar-brand">
              <RadarMark />
              <div>
                <p>GH Radar</p>
                <h2>Ask the radar</h2>
              </div>
            </div>
            <div className="ask-radar-status">
              <span aria-hidden="true" /> Stack planner live
            </div>
            <button type="button" className="ask-radar-close" onClick={closeChat} aria-label="Close chat">
              <span aria-hidden="true">×</span>
            </button>
          </header>

          <div ref={scrollRef} className="ask-radar-scroll">
            <div className="ask-radar-thread">
              {messages.length === 0 && (
                <div className="ask-radar-empty">
                  <p className="ask-radar-kicker">Every available repository in range</p>
                  <h3>What do you want to build?</h3>
                  <p>
                    Describe the product in plain words. The radar breaks it into layers,
                    scans the index for each layer and assembles a full open source stack.
                  </p>
                  <div className="ask-radar-suggestions">
                    {SUGGESTIONS.map((suggestion) => (
                      <button key={suggestion} type="button" onClick={() => void ask(suggestion)}>
                        <span aria-hidden="true" />
                        {suggestion}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {messages.map((message) => (
                <article
                  key={message.id}
                  ref={(node) => {
                    if (node) messageRefs.current.set(message.id, node);
                    else messageRefs.current.delete(message.id);
                  }}
                  className={`ask-message ask-message-${message.role}${message.error ? " ask-message-error" : ""}`}
                >
                  <div className="ask-message-label">{message.role === "user" ? "You" : "Radar"}</div>
                  <p>{message.text}</p>
                  {message.retryQuery && (
                    <button
                      type="button"
                      className="ask-retry"
                      onClick={() => void ask(message.retryQuery || "")}
                    >
                      Retry scan
                    </button>
                  )}
                  {message.results && message.results.length > 0 && (
                    <div className="ask-results">
                      {message.results.map((repo, index) => (
                        <a
                          key={repo.repoId}
                          className="ask-repo-card"
                          href={repo.url}
                          target="_blank"
                          rel="noreferrer"
                          style={{ "--card": index } as React.CSSProperties}
                        >
                          <div className="ask-repo-top">
                            <span className="ask-repo-rank">{String(index + 1).padStart(2, "0")}</span>
                            <span className="ask-repo-match">{Math.round((repo.rank ?? repo.score) * 100)}% signal</span>
                          </div>
                          <h4>{repo.fullName}</h4>
                          {repo.description && <p>{repo.description}</p>}
                          <div className="ask-repo-meta">
                            <span>{repo.language}</span>
                            <span>★ {formatStars(repo.stars)}</span>
                            {repo.growthStars !== null && repo.growthStars > 0 && (
                              <span>+{formatStars(repo.growthStars)} since listed</span>
                            )}
                          </div>
                          {repo.topics.length > 0 && (
                            <div className="ask-repo-topics">
                              {repo.topics.map((topic) => (
                                <span key={topic}>{topic}</span>
                              ))}
                            </div>
                          )}
                          <span className="ask-repo-open">Open repository</span>
                        </a>
                      ))}
                    </div>
                  )}
                  {message.plan && (
                    <div className="ask-plan">
                      <div className="ask-plan-head">
                        <h3>{message.plan.title}</h3>
                        <button type="button" className="ask-copy" onClick={() => void copyStack(message)}>
                          {copiedId === message.id ? "Copied" : "Copy stack"}
                        </button>
                      </div>
                      {message.plan.layers.map((layer, layerIndex) => (
                        <section key={layer.name} className="ask-layer">
                          <div className="ask-layer-head">
                            <span>{String(layerIndex + 1).padStart(2, "0")}</span>
                            <div>
                              <h4>{layer.name}</h4>
                              <p>{layer.purpose}</p>
                            </div>
                          </div>
                          <a className="ask-repo-card ask-pick" href={layer.pick.url} target="_blank" rel="noreferrer">
                            <div className="ask-repo-top">
                              <span className="ask-repo-rank">Top pick</span>
                              <span className="ask-repo-match">{Math.round((layer.pick.rank ?? layer.pick.score) * 100)}% signal</span>
                            </div>
                            <h4>{layer.pick.fullName}</h4>
                            {layer.pick.description && <p>{layer.pick.description}</p>}
                            <div className="ask-repo-meta">
                              <span>{layer.pick.language}</span>
                              <span>★ {formatStars(layer.pick.stars)}</span>
                              {layer.pick.growthStars !== null && layer.pick.growthStars > 0 && (
                                <span>+{formatStars(layer.pick.growthStars)} since listed</span>
                              )}
                            </div>
                            <span className="ask-repo-open">Open repository</span>
                          </a>
                          <p className="ask-why">{layer.why}</p>
                          {layer.alternatives.length > 0 && (
                            <div className="ask-alts">
                              <span>Also in range</span>
                              {layer.alternatives.map((alt) => (
                                <a key={alt.repoId} href={alt.url} target="_blank" rel="noreferrer">
                                  {alt.fullName} · ★ {formatStars(alt.stars)}
                                </a>
                              ))}
                            </div>
                          )}
                        </section>
                      ))}
                      {message.plan.buildOrder.length > 0 && (
                        <div className="ask-plan-list">
                          <h4>Build order</h4>
                          <ol>
                            {message.plan.buildOrder.map((step) => (
                              <li key={step}>{step}</li>
                            ))}
                          </ol>
                        </div>
                      )}
                      {message.plan.risks.length > 0 && (
                        <div className="ask-plan-list">
                          <h4>Watch out for</h4>
                          <ul>
                            {message.plan.risks.map((risk) => (
                              <li key={risk}>{risk}</li>
                            ))}
                          </ul>
                        </div>
                      )}
                      {message.plan.nextSteps.length > 0 && (
                        <div className="ask-plan-list">
                          <h4>First moves</h4>
                          <ul>
                            {message.plan.nextSteps.map((step) => (
                              <li key={step}>{step}</li>
                            ))}
                          </ul>
                        </div>
                      )}
                      <p className="ask-plan-note">
                        Picks come from newly listed repositories in the radar index. Open each
                        repository and check license, activity and fit before building on it.
                      </p>
                      <div className="ask-followups">
                        {FOLLOW_UPS.map((chip) => (
                          <button key={chip} type="button" disabled={loading} onClick={() => void ask(chip)}>
                            {chip}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </article>
              ))}

              {loading && (
                <div className="ask-scanning" role="status" aria-label="Scanning repositories">
                  <RadarMark />
                  <div>
                    <strong>{STAGES[stage]}</strong>
                    <span>Layer by layer, from meaning, stars and growth signals</span>
                  </div>
                  <i aria-hidden="true" />
                </div>
              )}
            </div>
          </div>

          <form className="ask-radar-composer" onSubmit={submit}>
            <label className="sr-only" htmlFor="ask-radar-input">
              Ask GH Radar
            </label>
            <textarea
              id="ask-radar-input"
              ref={inputRef}
              value={input}
              rows={1}
              maxLength={900}
              placeholder="Tell the radar what you want to build"
              onChange={(event) => setInput(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.shiftKey) {
                  event.preventDefault();
                  void ask(input);
                }
              }}
            />
            <button type="submit" disabled={loading || input.trim().length < 3}>
              {loading ? "Planning" : "Plan"}
            </button>
          </form>
        </section>
      )}
    </>
  );
}
