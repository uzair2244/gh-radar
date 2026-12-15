import { unstable_cache } from "next/cache";
import { Filter, Sort } from "mongodb";
import { getDb } from "./mongodb";
import { SCORE_STAGE, TIER_MINS, potentialScore } from "./scoring";
import {
  FacetValue,
  Facets,
  Filters,
  RadarStats,
  RepoDoc,
  RepoResult,
  RunInfo,
} from "./types";

const SORT_KEYS = [
  "stars", "newest", "forks", "updated", "potential", "listed", "growth",
] as const;
type SortKey = (typeof SORT_KEYS)[number];

/** Dimensions that a facet can be computed independently of. */
type FacetDim = "language" | "license" | "topic";
type SearchMode = "regex" | "text";

// Only fields the cards and scoring read. Returning whole documents made
// the home HTML several times larger than the visible content.
const REPO_PROJECTION = {
  _id: 0, repo_id: 1, full_name: 1, owner_login: 1, name: 1, html_url: 1,
  description: 1, topics: 1, language: 1, stars: 1, forks: 1,
  open_issues: 1, is_fork: 1, is_archived: 1, license: 1, created_at: 1,
  pushed_at: 1, matched_topics: 1, first_seen_at: 1, initial_stars: 1,
  baseline_at: 1, baseline_source: 1, growth_stars: 1, availability: 1,
} as const;
const HOUR = 3600;
const FIVE_MINUTES = 300;

export function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function readMany(
  params: Record<string, string | string[] | undefined>,
  key: string,
): string[] {
  const raw = params[key];
  if (raw === undefined) return [];
  const values = Array.isArray(raw) ? raw : [raw];
  return values
    .flatMap((value) => String(value).split(","))
    .map((value) => value.trim())
    .filter(Boolean)
    .slice(0, 40);
}

function readOne(
  params: Record<string, string | string[] | undefined>,
  key: string,
): string {
  const raw = params[key];
  return Array.isArray(raw) ? String(raw[0] ?? "") : String(raw ?? "");
}

function readNumber(
  params: Record<string, string | string[] | undefined>,
  key: string,
  fallback: number,
  max: number,
): number {
  const parsed = Number.parseInt(readOne(params, key), 10);
  if (!Number.isFinite(parsed) || parsed < 0) return fallback;
  return Math.min(parsed, max);
}

/** Turn a Next.js searchParams object into a validated filter set. */
export function parseFilters(
  params: Record<string, string | string[] | undefined>,
): Filters {
  const sortRaw = readOne(params, "sort") as SortKey;
  return {
    q: readOne(params, "q").trim().slice(0, 120),
    languages: readMany(params, "language"),
    licenses: readMany(params, "license"),
    topics: readMany(params, "topic"),
    minStars: readNumber(params, "stars", 0, 10_000_000),
    dateFrom: readOne(params, "from").trim(),
    dateTo: readOne(params, "to").trim(),
    sort: SORT_KEYS.includes(sortRaw) ? sortRaw : "stars",
    page: Math.max(1, readNumber(params, "page", 1, 100_000)),
    limit: Math.min(Math.max(readNumber(params, "limit", 24, 96), 1), 96),
  };
}

/** Stable cache key material. Order of facet picks must not split the cache. */
function normalizeFilters(filters: Filters): Filters {
  const sorted = (values: string[]) => [...new Set(values)].sort();
  return {
    ...filters,
    q: filters.q.trim(),
    languages: sorted(filters.languages),
    licenses: sorted(filters.licenses),
    topics: sorted(filters.topics),
  };
}

function filtersKey(filters: Filters): string {
  const f = normalizeFilters(filters);
  return JSON.stringify({ ...f, q: f.q.toLowerCase() });
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Search strategy.
 *
 * A quoted phrase and a single token keep the old partial match behaviour,
 * because people type the start of a repo name and expect it to match. That
 * path is a case insensitive regex and cannot use a normal index well.
 *
 * Two or more unquoted words use the MongoDB text index when it exists.
 * Each word is quoted in the text query, so every word must appear somewhere
 * in the name, description or topics. Word order and partial words are not
 * preserved on that path. If the text index has not been created yet, the
 * query fails once, we remember that for an hour, and regex takes over.
 */
export function searchModeFor(q: string): SearchMode {
  const trimmed = q.trim();
  if (!trimmed) return "regex";
  if (/^".*"$/.test(trimmed)) return "regex";
  return trimmed.split(/\s+/).filter(Boolean).length >= 2 ? "text" : "regex";
}

function searchClause(q: string, mode: SearchMode): Filter<RepoDoc> {
  const trimmed = q.trim();
  if (mode === "text") {
    const search = trimmed
      .split(/\s+/)
      .filter(Boolean)
      .map((token) => `"${token.replace(/["\\]/g, " ")}"`)
      .join(" ");
    return { $text: { $search: search } } as Filter<RepoDoc>;
  }
  const phrase = /^"(.*)"$/.exec(trimmed)?.[1] ?? trimmed;
  const rx = new RegExp(escapeRegex(phrase), "i");
  return {
    $or: [{ full_name: rx }, { name: rx }, { description: rx }, { topics: rx }],
  } as Filter<RepoDoc>;
}

/**
 * Build the MongoDB match for the active filters.
 *
 * `skipDim` exists for facet counting: a language facet is computed with the
 * language filter removed, so its counts still reflect the topic and search
 * filters you have active.
 */
export function buildMatch(
  filters: Filters,
  skipDim?: FacetDim,
  mode: SearchMode = searchModeFor(filters.q),
): Filter<RepoDoc> {
  const clauses: Filter<RepoDoc>[] = [];

  if (filters.q) clauses.push(searchClause(filters.q, mode));

  if (filters.languages.length && skipDim !== "language") {
    clauses.push({ language: { $in: filters.languages } } as Filter<RepoDoc>);
  }

  if (filters.licenses.length && skipDim !== "license") {
    clauses.push({
      "license.spdx_id": { $in: filters.licenses },
    } as Filter<RepoDoc>);
  }

  if (filters.topics.length && skipDim !== "topic") {
    clauses.push({ topics: { $all: filters.topics } } as Filter<RepoDoc>);
  }

  if (filters.minStars > 0) {
    clauses.push({ stars: { $gte: filters.minStars } } as Filter<RepoDoc>);
  }

  if (ISO_DATE.test(filters.dateFrom)) {
    clauses.push({ created_at: { $gte: filters.dateFrom } } as Filter<RepoDoc>);
  }
  if (filters.sort === "growth") {
    // Growth since listing is only provable for listing baselines.
    clauses.push({
      baseline_source: "listing",
      initial_stars: { $exists: true },
    } as Filter<RepoDoc>);
  }

  if (ISO_DATE.test(filters.dateTo)) {
    clauses.push({
      created_at: { $lte: `${filters.dateTo}T23:59:59.999Z` },
    } as Filter<RepoDoc>);
  }

  if (clauses.length === 0) return {};
  if (clauses.length === 1) return clauses[0];
  return { $and: clauses };
}

const globalForSearch = globalThis as unknown as {
  __ghRadarTextIndexMissingUntil?: number;
};

function isMissingTextIndex(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return /text index|no text index|index.*\$text/i.test(message);
}

/** Run a query in text mode when eligible, with one safe regex fallback. */
async function withSearchFallback<T>(
  filters: Filters,
  run: (mode: SearchMode) => Promise<T>,
): Promise<T> {
  const mode = searchModeFor(filters.q);
  if (mode !== "text") return run("regex");
  if ((globalForSearch.__ghRadarTextIndexMissingUntil ?? 0) > Date.now()) {
    return run("regex");
  }
  try {
    return await run("text");
  } catch (error) {
    if (!isMissingTextIndex(error)) throw error;
    globalForSearch.__ghRadarTextIndexMissingUntil = Date.now() + HOUR * 1000;
    return run("regex");
  }
}

function sortSpecFor(sort: Filters["sort"]): Sort {
  switch (sort) {
    case "newest":
      return { created_at: -1, repo_id: 1 };
    case "forks":
      return { forks: -1, repo_id: 1 };
    case "updated":
      return { updated_at: -1, repo_id: 1 };
    case "potential":
      return { potentialScore: -1, repo_id: 1 };
    case "listed":
      return { first_seen_at: -1, repo_id: 1 };
    case "growth":
      return { growth_stars: -1, repo_id: 1 };
    case "stars":
    default:
      return { stars: -1, repo_id: 1 };
  }
}

function plainRepo(doc: RepoDoc): RepoDoc {
  // Cached values must be serializable. The projection already drops _id,
  // and this round trip drops any driver specific value that slips through.
  const plain = JSON.parse(JSON.stringify(doc)) as RepoDoc;
  // Cards clamp description to three lines and show six topics, so longer
  // values only inflate the page payload.
  if (plain.description && plain.description.length > 300) {
    plain.description = plain.description.slice(0, 300);
  }
  if (Array.isArray(plain.topics)) plain.topics = plain.topics.slice(0, 8);
  if (Array.isArray(plain.matched_topics)) {
    plain.matched_topics = plain.matched_topics.slice(0, 5);
  }
  return plain;
}

async function getReposUncached(filters: Filters): Promise<RepoResult> {
  const db = await getDb();
  const repos = db.collection<RepoDoc>("repos");
  const skip = (filters.page - 1) * filters.limit;

  return withSearchFallback(filters, async (mode) => {
    const match = buildMatch(filters, undefined, mode);
    const hasMatch = Object.keys(match).length > 0;

    const countPromise = hasMatch
      ? repos.countDocuments(match)
      : repos.estimatedDocumentCount();

    let docsPromise: Promise<RepoDoc[]>;
    if (filters.sort === "potential") {
      // Potential is computed, so MongoDB must score matches before sorting.
      // The five minute result cache keeps repeat navigation off this path.
      docsPromise = repos
        .aggregate(
          [
            { $match: match },
            SCORE_STAGE,
            { $sort: sortSpecFor(filters.sort) },
            { $skip: skip },
            { $limit: filters.limit },
            { $project: { ...REPO_PROJECTION, potentialScore: 1 } },
          ],
          { allowDiskUse: true },
        )
        .toArray() as Promise<RepoDoc[]>;
    } else {
      // Fast path. Sort and limit with an index first, then score only the
      // page being shown. This was the main navigation cost.
      docsPromise = repos
        .find(match, { projection: REPO_PROJECTION })
        .sort(sortSpecFor(filters.sort))
        .skip(skip)
        .limit(filters.limit)
        .toArray()
        .then((rows) => {
          const now = new Date();
          return rows.map((row) => ({
            ...row,
            potentialScore: potentialScore(row, now),
          }));
        });
    }

    const [docs, total] = await Promise.all([docsPromise, countPromise]);
    return {
      docs: docs.map(plainRepo),
      total,
      page: filters.page,
      pages: Math.max(1, Math.ceil(total / filters.limit)),
    };
  });
}

const getReposCached = unstable_cache(
  async (key: string, filters: Filters) => {
    void key;
    return getReposUncached(filters);
  },
  ["gh-radar-repos"],
  { revalidate: FIVE_MINUTES, tags: ["gh-radar-data"] },
);

export async function getRepos(filters: Filters): Promise<RepoResult> {
  const normalized = normalizeFilters(filters);
  return getReposCached(filtersKey(normalized), normalized);
}

type FacetRow = { _id: string | null; count: number };

function toFacetValues(rows: FacetRow[], emptyLabel = "Unknown"): FacetValue[] {
  return rows.map((row) => ({
    value: row._id ?? "",
    label: row._id ?? emptyLabel,
    count: row.count,
  }));
}

async function getBoundsUncached(): Promise<Pick<Facets, "dateRange" | "maxStars">> {
  const db = await getDb();
  const repos = db.collection<RepoDoc>("repos");
  const [oldest, newest, starred] = await Promise.all([
    repos
      .find({}, { projection: { _id: 0, created_at: 1 } })
      .sort({ created_at: 1, repo_id: 1 })
      .limit(1)
      .toArray(),
    repos
      .find({}, { projection: { _id: 0, created_at: 1 } })
      .sort({ created_at: -1, repo_id: 1 })
      .limit(1)
      .toArray(),
    repos
      .find({}, { projection: { _id: 0, stars: 1 } })
      .sort({ stars: -1, repo_id: 1 })
      .limit(1)
      .toArray(),
  ]);
  return {
    dateRange: {
      from: oldest[0]?.created_at ? oldest[0].created_at.slice(0, 10) : null,
      to: newest[0]?.created_at ? newest[0].created_at.slice(0, 10) : null,
    },
    maxStars: starred[0]?.stars ?? 100,
  };
}

const getBoundsCached = unstable_cache(getBoundsUncached, ["gh-radar-bounds"], {
  revalidate: HOUR,
  tags: ["gh-radar-data"],
});

async function getFacetsUncached(filters: Filters): Promise<Facets> {
  const db = await getDb();
  const repos = db.collection<RepoDoc>("repos");

  return withSearchFallback(filters, async (mode) => {
    const [languages, licenses, topics, bounds] = await Promise.all([
      repos
        .aggregate([
          { $match: buildMatch(filters, "language", mode) },
          { $group: { _id: "$language", count: { $sum: 1 } } },
          { $sort: { count: -1 } },
          { $limit: 16 },
        ])
        .toArray() as Promise<FacetRow[]>,
      repos
        .aggregate([
          { $match: buildMatch(filters, "license", mode) },
          { $group: { _id: "$license.spdx_id", count: { $sum: 1 } } },
          { $sort: { count: -1 } },
          { $limit: 16 },
        ])
        .toArray() as Promise<FacetRow[]>,
      repos
        .aggregate([
          { $match: buildMatch(filters, "topic", mode) },
          { $unwind: "$topics" },
          { $group: { _id: "$topics", count: { $sum: 1 } } },
          { $sort: { count: -1 } },
          { $limit: 40 },
        ])
        .toArray() as Promise<FacetRow[]>,
      getBoundsCached(),
    ]);

    return {
      languages: toFacetValues(languages),
      licenses: toFacetValues(licenses),
      topics: toFacetValues(topics),
      dateRange: bounds.dateRange,
      maxStars: bounds.maxStars,
    };
  });
}

const getFacetsCached = unstable_cache(
  async (key: string, filters: Filters) => {
    void key;
    return getFacetsUncached(filters);
  },
  ["gh-radar-facets"],
  { revalidate: HOUR, tags: ["gh-radar-data"] },
);

export async function getFacets(filters: Filters): Promise<Facets> {
  const normalized = normalizeFilters(filters);
  // Page and limit do not change facet counts, so keep them out of the key.
  const facetFilters = { ...normalized, page: 1, limit: 24 };
  return getFacetsCached(filtersKey(facetFilters), facetFilters);
}

async function countAllReposUncached(): Promise<number> {
  const db = await getDb();
  return db.collection<RepoDoc>("repos").estimatedDocumentCount();
}

export const countAllRepos = unstable_cache(
  countAllReposUncached,
  ["gh-radar-total"],
  { revalidate: HOUR, tags: ["gh-radar-data"] },
);

/**
 * Headline figures for the insight band. This still scores the collection
 * in MongoDB, so it is cached for an hour instead of running on navigation.
 */
async function getStatsUncached(): Promise<RadarStats> {
  const db = await getDb();
  const repos = db.collection<RepoDoc>("repos");

  const [row] = await repos
    .aggregate([
      SCORE_STAGE,
      {
        $group: {
          _id: null,
          total: { $sum: 1 },
          gainingTraction: { $sum: { $cond: [{ $gte: ["$stars", 10] }, 1, 0] } },
          breakout: {
            $sum: { $cond: [{ $gte: ["$potentialScore", TIER_MINS.breakout] }, 1, 0] },
          },
          rising: {
            $sum: {
              $cond: [
                {
                  $and: [
                    { $gte: ["$potentialScore", TIER_MINS.rising] },
                    { $lt: ["$potentialScore", TIER_MINS.breakout] },
                  ],
                },
                1,
                0,
              ],
            },
          },
          pushedToday: {
            $sum: {
              $cond: [
                {
                  $lte: [
                    {
                      $dateDiff: {
                        startDate: {
                          $ifNull: [{ $toDate: "$pushed_at" }, new Date(0)],
                        },
                        endDate: "$$NOW",
                        unit: "day",
                      },
                    },
                    1,
                  ],
                },
                1,
                0,
              ],
            },
          },
          days: { $addToSet: "$last_run_date" },
        },
      },
      {
        $project: {
          _id: 0,
          total: 1,
          gainingTraction: 1,
          breakout: 1,
          rising: 1,
          pushedToday: 1,
          daysCovered: { $size: "$days" },
        },
      },
    ])
    .toArray();

  const daysCovered = row?.daysCovered ?? 0;

  return {
    total: row?.total ?? 0,
    gainingTraction: row?.gainingTraction ?? 0,
    breakout: row?.breakout ?? 0,
    rising: row?.rising ?? 0,
    pushedToday: row?.pushedToday ?? 0,
    daysCovered,
    dateFilterInert: daysCovered <= 1,
  };
}

export const getStats = unstable_cache(getStatsUncached, ["gh-radar-stats"], {
  revalidate: HOUR,
  tags: ["gh-radar-data"],
});

async function getRunInfoUncached(): Promise<RunInfo | null> {
  const db = await getDb();
  const run = await db
    .collection("runs")
    .findOne({}, { sort: { started_at: -1 }, projection: { _id: 0 } });
  if (!run) return null;
  return {
    window: typeof run.window === "string" ? run.window : undefined,
    status: typeof run.status === "string" ? run.status : undefined,
    repos_new: typeof run.repos_new === "number" ? run.repos_new : undefined,
    repos_touched:
      typeof run.repos_touched === "number" ? run.repos_touched : undefined,
    finished_at:
      typeof run.finished_at === "string" ? run.finished_at : undefined,
    // Only the count reaches the page. Raw warning text stays in the database.
    warnings: Array.isArray(run.warnings)
      ? run.warnings.map(() => "warning")
      : [],
    days_collected:
      typeof run.days_collected === "number" ? run.days_collected : undefined,
  };
}

export const getRunInfo = unstable_cache(getRunInfoUncached, ["gh-radar-run"], {
  revalidate: HOUR,
  tags: ["gh-radar-data"],
});

/** Biggest verified growth stories, for the Spotted Early section. */
async function getSpottedEarlyUncached(): Promise<RepoDoc[]> {
  const db = await getDb();
  const rows = await db
    .collection<RepoDoc>("repos")
    .find(
      { baseline_source: "listing", growth_stars: { $gte: 100 } },
      { projection: REPO_PROJECTION },
    )
    .sort({ growth_stars: -1, repo_id: 1 })
    .limit(6)
    .toArray();
  const now = new Date();
  return rows.map((row) =>
    plainRepo({ ...row, potentialScore: potentialScore(row, now) }),
  );
}



export const getSpottedEarly = unstable_cache(
  getSpottedEarlyUncached,
  ["gh-radar-spotted-early"],
  { revalidate: FIVE_MINUTES, tags: ["gh-radar-data"] },
);
