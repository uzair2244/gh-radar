"use client";

import dynamic from "next/dynamic";
import { useState } from "react";

// The full chat loads only after a visitor taps the button, so the home
// page ships a tiny shell instead of the whole chat bundle up front.
const AskRadarChat = dynamic(
  () => import("./AskRadarChat").then((mod) => mod.AskRadarChat),
  { ssr: false },
);

export function AskRadarLazy() {
  const [loaded, setLoaded] = useState(false);
  if (loaded) return <AskRadarChat autoOpen />;
  return (
    <button
      type="button"
      className="ask-radar-button"
      aria-label="Open Ask GH Radar chat"
      aria-haspopup="dialog"
      onClick={() => setLoaded(true)}
    >
      <span className="ask-radar-mark ask-radar-mark-small" aria-hidden="true">
        <span className="ask-radar-ring ask-radar-ring-one" />
        <span className="ask-radar-ring ask-radar-ring-two" />
        <span className="ask-radar-sweep" />
        <span className="ask-radar-core" />
        <span className="ask-radar-blip ask-radar-blip-one" />
        <span className="ask-radar-blip ask-radar-blip-two" />
      </span>
      <span>Ask Radar</span>
    </button>
  );
}
