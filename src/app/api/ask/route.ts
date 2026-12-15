import { NextResponse } from "next/server";
import { getDb } from "@/lib/mongodb";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

type BridgeHit = {
  repo_id: number;
  full_name: string;
  score: number;
  language?: string | null;
  stars?: number;
  topics?: string[];
  created_at?: string | null;
};

type BridgeLayer = {
  name: string;
  purpose: string;
  why: string;
  pick: BridgeHit;
  alternatives: BridgeHit[];
};

const buckets = new Map<string, { count: number; resetAt: number }>();

function rateLimited(request: Request, kind: string, limit: number) {
  const ip =
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    request.headers.get("x-real-ip") ||
    "unknown";
  const key = `${kind}:${ip}`;
  const now = Date.now();
  const current = buckets.get(key);
  if (!current || current.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + 60_000 });
    return false;
  }
  current.count += 1;
  return current.count > limit;
}

function cleanText(value: unknown, max = 320) {
  if (typeof value !== "string") return "";
  return value.replace(/\s+/g, " ").trim().slice(0, max);
}

/** Prose shown to visitors carries no dash punctuation. */
function cleanProse(value: unknown, max = 900) {
  let text = cleanText(value, max).replace(/[—–\u2011]/g, ",");
  text = text.replace(/(\w)-(\w)/g, "$1 $2").replace(/(\w)-(\w)/g, "$1 $2");
  return text;
}

function bridgeConfig() {
  const url = process.env.GH_RADAR_BRIDGE_URL?.replace(/\/$/, "");
  const token = process.env.GH_RADAR_BRIDGE_TOKEN;
  return url && token ? { url, token } : null;
}

async function enrich(hits: BridgeHit[]) {
  const ids = [...new Set(hits.map((hit) => hit.repo_id).filter(Number.isFinite))];
  let details = new Map<number, Record<string, unknown>>();
  if (ids.length) {
    try {
      const db = await getDb();
      const docs = await db
        .collection("repos")
        .find(
          { repo_id: { $in: ids } },
          {
            projection: {
              _id: 0, repo_id: 1, description: 1, html_url: 1,
              initial_stars: 1, growth_stars: 1, forks: 1,
            },
          },
        )
        .toArray();
      details = new Map(docs.map((doc) => [Number(doc.repo_id), doc]));
    } catch {
      details = new Map();
    }
  }
  return (hit: BridgeHit) => {
    const doc = details.get(hit.repo_id);
    const stars = Math.max(0, Number(hit.stars) || 0);
    const initialStars =
      typeof doc?.initial_stars === "number" ? doc.initial_stars : null;
    const growth =
      typeof doc?.growth_stars === "number"
        ? doc.growth_stars
        : initialStars === null
          ? null
          : Math.max(0, stars - initialStars);
    return {
      repoId: hit.repo_id,
      fullName: hit.full_name,
      score: hit.score,
      rank: typeof (hit as { rank?: number }).rank === "number" ? (hit as { rank?: number }).rank : hit.score,
      language: hit.language || "Unknown",
      stars,
      forks: typeof doc?.forks === "number" ? doc.forks : null,
      topics: Array.isArray(hit.topics) ? hit.topics.slice(0, 5) : [],
      createdAt: hit.created_at || null,
      description: cleanText(doc?.description),
      growthStars: growth,
      url:
        typeof doc?.html_url === "string" && doc.html_url.startsWith("https://github.com/")
          ? doc.html_url
          : `https://github.com/${hit.full_name}`,
    };
  };
}

async function planMode(body: Record<string, unknown>, idea: string) {
  const bridge = bridgeConfig();
  if (!bridge) {
    return NextResponse.json(
      { error: "Ask GH Radar is warming up. Try again soon." },
      { status: 503 },
    );
  }
  const history = Array.isArray(body.history) ? body.history.slice(-6) : [];
  let data: Record<string, unknown>;
  try {
    const response = await fetch(`${bridge.url}/plan`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${bridge.token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        idea,
        constraints: cleanText(body.constraints, 400),
        history,
      }),
      signal: AbortSignal.timeout(55_000),
      cache: "no-store",
    });
    if (response.status === 429) {
      return NextResponse.json(
        { error: "The radar is busy. Wait a minute and try again." },
        { status: 429 },
      );
    }
    if (!response.ok) throw new Error("bridge plan failed");
    data = (await response.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json(
      { error: "The planner lost signal. Check the connection and retry." },
      { status: 502 },
    );
  }

  const rawLayers = (Array.isArray(data.layers) ? data.layers : []) as BridgeLayer[];
  const allHits = rawLayers.flatMap((layer) => [layer.pick, ...(layer.alternatives || [])]);
  const toCard = await enrich(allHits);
  const layers = rawLayers
    .filter((layer) => layer?.pick?.full_name)
    .map((layer) => ({
      name: cleanProse(layer.name, 80),
      purpose: cleanProse(layer.purpose, 300),
      why: cleanProse(layer.why, 700),
      pick: toCard(layer.pick),
      alternatives: (layer.alternatives || []).map(toCard),
    }));

  const cleanList = (value: unknown, limit: number) =>
    (Array.isArray(value) ? value : [])
      .map((item) => cleanProse(item, 300))
      .filter(Boolean)
      .slice(0, limit);

  return NextResponse.json({
    mode: "plan",
    title: cleanProse(data.title, 120) || "Your stack blueprint",
    answer: cleanProse(data.summary, 1100),
    layers,
    buildOrder: cleanList(data.build_order, 6),
    risks: cleanList(data.risks, 4),
    nextSteps: cleanList(data.next_steps, 4),
    provider: typeof data.provider === "string" ? data.provider : "fallback",
    latencyMs: typeof data.latency_ms === "number" ? data.latency_ms : null,
    cached: data.cached === true,
  });
}

async function searchMode(query: string) {
  const bridge = bridgeConfig();
  if (!bridge) {
    return NextResponse.json(
      { error: "Ask GH Radar is warming up. Try again soon." },
      { status: 503 },
    );
  }
  let hits: BridgeHit[] = [];
  try {
    const response = await fetch(`${bridge.url}/search`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${bridge.token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ query, limit: 20 }),
      signal: AbortSignal.timeout(15_000),
      cache: "no-store",
    });
    if (response.status === 429) {
      return NextResponse.json(
        { error: "The radar is busy. Wait a minute and scan again." },
        { status: 429 },
      );
    }
    if (!response.ok) throw new Error("bridge search failed");
    const data = (await response.json()) as { results?: BridgeHit[] };
    hits = Array.isArray(data.results) ? data.results : [];
  } catch {
    return NextResponse.json(
      { error: "The scan lost signal. Check the connection and retry." },
      { status: 502 },
    );
  }
  const ranked = hits
    .filter((hit) => Number.isFinite(hit.repo_id) && hit.full_name)
    .map((hit) => {
      const stars = Math.max(0, Number(hit.stars) || 0);
      const starSignal = Math.min(1, Math.log10(stars + 1) / 5);
      return { ...hit, stars, rank: hit.score * 0.5 + starSignal * 0.5 };
    })
    .sort((a, b) => b.rank - a.rank)
    .slice(0, 8);
  const toCard = await enrich(ranked);
  const results = ranked.map(toCard);
  const top = results[0];
  const answer = top
    ? `Scan complete. ${results.length} signals matched your request. Strongest signal is ${top.fullName} with a ${Math.round((top.rank ?? top.score) * 100)} percent signal and ${top.stars.toLocaleString()} star${top.stars === 1 ? "" : "s"}. Open a card to inspect the repository.`
    : "Scan complete. No strong signal matched that request. Try naming the language, the tool type or the problem in simpler words.";
  return NextResponse.json({ mode: "search", answer, results });
}

export async function POST(request: Request) {
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Tell the radar what you want to build." }, { status: 400 });
  }
  const idea = cleanText(body.idea ?? body.query, 900);
  if (idea.length < 3) {
    return NextResponse.json(
      { error: "Tell the radar what you want to build." },
      { status: 400 },
    );
  }
  const mode = body.mode === "search" ? "search" : "plan";
  if (rateLimited(request, mode, mode === "plan" ? 10 : 20)) {
    return NextResponse.json(
      { error: "The radar is busy. Wait a minute and try again." },
      { status: 429 },
    );
  }
  return mode === "search" ? searchMode(idea) : planMode(body, idea);
}
