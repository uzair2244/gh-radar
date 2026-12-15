import { NextResponse } from "next/server";
import { getDb } from "@/lib/mongodb";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type BridgeHit = {
  repo_id: number;
  full_name: string;
  score: number;
  language?: string | null;
  stars?: number;
  topics?: string[];
  created_at?: string | null;
};

const buckets = new Map<string, { count: number; resetAt: number }>();

function rateLimited(request: Request) {
  const ip =
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    request.headers.get("x-real-ip") ||
    "unknown";
  const now = Date.now();
  const current = buckets.get(ip);
  if (!current || current.resetAt <= now) {
    buckets.set(ip, { count: 1, resetAt: now + 60_000 });
    return false;
  }
  current.count += 1;
  return current.count > 20;
}

function cleanText(value: unknown, max = 320) {
  if (typeof value !== "string") return "";
  return value.replace(/\s+/g, " ").trim().slice(0, max);
}

export async function POST(request: Request) {
  if (rateLimited(request)) {
    return NextResponse.json(
      { error: "The radar is busy. Wait a minute and scan again." },
      { status: 429 },
    );
  }

  let body: { query?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Send a question to scan." }, { status: 400 });
  }

  const query = cleanText(body.query, 500);
  if (query.length < 3) {
    return NextResponse.json(
      { error: "Ask for a tool, a stack or a problem to solve." },
      { status: 400 },
    );
  }

  const bridgeUrl = process.env.GH_RADAR_BRIDGE_URL?.replace(/\/$/, "");
  const bridgeToken = process.env.GH_RADAR_BRIDGE_TOKEN;
  if (!bridgeUrl || !bridgeToken) {
    return NextResponse.json(
      { error: "Ask GH Radar is warming up. Try again soon." },
      { status: 503 },
    );
  }

  let hits: BridgeHit[] = [];
  try {
    const response = await fetch(`${bridgeUrl}/search`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${bridgeToken}`,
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
      return { ...hit, stars, rank: hit.score * 0.84 + starSignal * 0.16 };
    })
    .sort((a, b) => b.rank - a.rank)
    .slice(0, 8);

  let details = new Map<number, Record<string, unknown>>();
  try {
    const db = await getDb();
    const docs = await db
      .collection("repos")
      .find(
        { repo_id: { $in: ranked.map((hit) => hit.repo_id) } },
        {
          projection: {
            _id: 0,
            repo_id: 1,
            description: 1,
            html_url: 1,
            initial_stars: 1,
            growth_stars: 1,
            first_seen_at: 1,
            forks: 1,
          },
        },
      )
      .toArray();
    details = new Map(docs.map((doc) => [Number(doc.repo_id), doc]));
  } catch {
    details = new Map();
  }

  const results = ranked.map((hit) => {
    const doc = details.get(hit.repo_id);
    const initialStars =
      typeof doc?.initial_stars === "number" ? doc.initial_stars : null;
    const growth =
      typeof doc?.growth_stars === "number"
        ? doc.growth_stars
        : initialStars === null
          ? null
          : Math.max(0, hit.stars - initialStars);
    return {
      repoId: hit.repo_id,
      fullName: hit.full_name,
      score: hit.score,
      language: hit.language || "Unknown",
      stars: hit.stars,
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
  });

  const top = results[0];
  const answer = top
    ? `Scan complete. ${results.length} signals matched your request. Strongest signal is ${top.fullName} with a ${Math.round(top.score * 100)} percent match and ${top.stars.toLocaleString()} stars. Open a card to inspect the repository.`
    : "Scan complete. No strong signal matched that request. Try naming the language, the tool type or the problem in simpler words.";

  return NextResponse.json({ answer, results });
}
