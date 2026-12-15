"use client";

import { FormEvent, useEffect, useRef, useState } from "react";

type RepoResult = {
  repoId: number;
  fullName: string;
  score: number;
  language: string;
  stars: number;
  forks: number | null;
  topics: string[];
  createdAt: string | null;
  description: string;
  growthStars: number | null;
  url: string;
};

type Message = {
  id: number;
  role: "user" | "radar";
  text: string;
  results?: RepoResult[];
  error?: boolean;
  retryQuery?: string;
};

const SUGGESTIONS = [
  "Rising AI agent repos in TypeScript",
  "Text to CAD MCP tools",
  "Rust terminal file manager",
  "Small repos worth contributing to",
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

export function AskRadarChat() {
  const [phase, setPhase] = useState<"closed" | "opening" | "open" | "closing">("closed");
  const [origin, setOrigin] = useState({ x: "92%", y: "92%" });
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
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
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape" && phase === "open") closeChat();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [phase]);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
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
    try {
      const response = await fetch("/api/ask", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ query }),
      });
      const data = (await response.json()) as {
        answer?: string;
        results?: RepoResult[];
        error?: string;
      };
      if (!response.ok) throw new Error(data.error || "The scan lost signal. Retry in a moment.");
      setMessages((current) => [
        ...current,
        {
          id: idRef.current++,
          role: "radar",
          text: data.answer || "Scan complete.",
          results: data.results || [],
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
              <span aria-hidden="true" /> Semantic scan live
            </div>
            <button type="button" className="ask-radar-close" onClick={closeChat} aria-label="Close chat">
              <span aria-hidden="true">×</span>
            </button>
          </header>

          <div ref={scrollRef} className="ask-radar-scroll">
            <div className="ask-radar-thread">
              {messages.length === 0 && (
                <div className="ask-radar-empty">
                  <p className="ask-radar-kicker">132,266 repositories in range</p>
                  <h3>What should the radar find?</h3>
                  <p>
                    Describe a tool, a stack or a problem. The scan reads meaning across the
                    index and returns the strongest repository signals.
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
                            <span className="ask-repo-match">{Math.round(repo.score * 100)}% match</span>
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
                </article>
              ))}

              {loading && (
                <div className="ask-scanning" role="status" aria-label="Scanning repositories">
                  <RadarMark />
                  <div>
                    <strong>Scanning the field</strong>
                    <span>Reading meaning, stars and growth signals</span>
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
              maxLength={500}
              placeholder="Ask for a tool, a stack or a problem"
              onChange={(event) => setInput(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.shiftKey) {
                  event.preventDefault();
                  void ask(input);
                }
              }}
            />
            <button type="submit" disabled={loading || input.trim().length < 3}>
              {loading ? "Scanning" : "Scan"}
            </button>
          </form>
        </section>
      )}
    </>
  );
}
