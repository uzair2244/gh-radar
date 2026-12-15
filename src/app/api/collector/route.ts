import { createHash, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { ObjectId, type Db, type Document } from "mongodb";
import { getDb } from "@/lib/mongodb";

export const dynamic = "force-dynamic";

const STATE_ID = "gh_radar_collector";
const MAX_BODY_BYTES = 2_000_000;
const MAX_REPO_BATCH = 200;

const MUTABLE_FIELDS = [
  "node_id", "full_name", "owner_login", "name", "html_url", "clone_url",
  "description", "topics", "language", "languages_count", "stars", "forks",
  "watchers", "open_issues", "size_kb", "is_fork", "is_archived",
  "is_disabled", "has_wiki", "has_issues", "has_discussions",
  "default_branch", "license", "created_at", "pushed_at", "updated_at",
  "last_run_date",
] as const;

const REPO_FIELDS = new Set<string>([
  "repo_id", "matched_topics", "matched_queries", ...MUTABLE_FIELDS,
]);

const RUN_FIELDS = new Set([
  "started_at", "finished_at", "status", "mode", "window", "window_end",
  "days_collected", "remaining_days", "queries_planned", "queries_ok",
  "queries_failed", "queries_skipped", "items_fetched", "items_kept",
  "repos_touched", "repos_new", "requests_made", "throttle_events",
  "retry_queue_size", "warnings", "licenses", "topics", "collector",
  "collector_version", "note", "refresh_status", "refresh_mode",
  "refresh_queued", "refresh_updated", "refresh_unavailable",
  "refresh_missing", "refresh_errors", "refresh_snapshots",
  "refresh_requests", "refresh_renamed", "breakout_touched", "breakout_new",
  "breakout_requests",
]);

class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

function json(body: unknown, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

function fail(status: number, message: string): never {
  throw new HttpError(status, message);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function payloadRecord(payload: unknown): Record<string, unknown> {
  if (!isRecord(payload)) fail(400, "payload must be an object");
  return payload;
}

function allowKeys(
  value: Record<string, unknown>,
  allowed: Set<string>,
  label: string,
) {
  for (const key of Object.keys(value)) {
    if (!allowed.has(key)) fail(400, `${label} field not allowed: ${key}`);
  }
}

function reqString(
  value: unknown,
  label: string,
  maxLength = 500,
): string {
  if (typeof value !== "string" || value.length === 0 || value.length > maxLength) {
    fail(400, `${label} must be a string`);
  }
  return value;
}

function optStringOrNull(
  value: unknown,
  label: string,
  maxLength = 2000,
): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== "string" || value.length > maxLength) {
    fail(400, `${label} must be a string or null`);
  }
  return value;
}

function reqIso(value: unknown, label: string): string {
  const text = reqString(value, label, 64);
  if (Number.isNaN(Date.parse(text))) fail(400, `${label} must be an ISO date`);
  return text;
}

function reqDate(value: unknown, label: string): string {
  const text = reqString(value, label, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) fail(400, `${label} must be a date`);
  return text;
}

function reqOwner(payload: Record<string, unknown>): string {
  return reqString(payload.owner, "owner", 128);
}

function stringArray(
  value: unknown,
  label: string,
  maxItems: number,
  maxLength = 500,
): string[] {
  if (!Array.isArray(value) || value.length > maxItems) {
    fail(400, `${label} must be an array`);
  }
  return value.map((item) => reqString(item, label, maxLength));
}

function boundedInt(
  value: unknown,
  label: string,
  min: number,
  max: number,
  fallback: number,
): number {
  if (value === undefined) return fallback;
  if (typeof value !== "number" || !Number.isInteger(value) || value < min || value > max) {
    fail(400, `${label} is out of range`);
  }
  return value;
}

function authorized(request: Request): boolean {
  const expected = process.env.GH_RADAR_COLLECTOR_KEY;
  if (!expected) fail(503, "collector key is not configured");
  const header = request.headers.get("authorization") ?? "";
  const supplied = header.startsWith("Bearer ") ? header.slice(7) : "";
  const suppliedHash = createHash("sha256").update(supplied).digest();
  const expectedHash = createHash("sha256").update(expected).digest();
  return timingSafeEqual(suppliedHash, expectedHash);
}

function publicState(doc: Document | null) {
  if (!doc) {
    return {
      lock_owner: null,
      lock_expires_at: null,
      watermark_date: null,
      retry_queue: [],
      in_progress: null,
    };
  }
  return {
    lock_owner: doc.lock_owner ?? null,
    lock_expires_at: doc.lock_expires_at ?? null,
    watermark_date: doc.watermark_date ?? null,
    retry_queue: doc.retry_queue ?? [],
    in_progress: doc.in_progress ?? null,
    updated_at: doc.updated_at ?? null,
  };
}

async function stateEnsure(db: Db) {
  const coll = db.collection("collector_state");
  await coll.updateOne(
    { _id: STATE_ID as never },
    {
      $setOnInsert: {
        _id: STATE_ID,
        lock_owner: null,
        lock_expires_at: null,
        watermark_date: null,
        retry_queue: [],
        in_progress: null,
        updated_at: new Date().toISOString(),
      },
    },
    { upsert: true },
  );
  return publicState(await coll.findOne({ _id: STATE_ID as never }));
}

async function stateRead(db: Db) {
  return publicState(
    await db.collection("collector_state").findOne({ _id: STATE_ID as never }),
  );
}

async function assertOwner(db: Db, owner: string) {
  const state = await stateRead(db);
  if (state.lock_owner !== owner) fail(409, "collector lock is not held by this run");
}

async function stateUpdate(
  db: Db,
  owner: string,
  fields: Document,
  now: string,
) {
  const result = await db.collection("collector_state").updateOne(
    { _id: STATE_ID as never, lock_owner: owner },
    { $set: { ...fields, updated_at: now } },
  );
  if (result.matchedCount === 0) await assertOwner(db, owner);
  return { ok: true };
}

function validateCheckpoint(value: unknown) {
  if (value === null) return null;
  if (!isRecord(value)) fail(400, "checkpoint must be an object or null");
  allowKeys(
    value,
    new Set([
      "window", "window_start", "window_end", "mode",
      "completed_query_keys", "started_at",
    ]),
    "checkpoint",
  );
  return {
    window: reqString(value.window, "checkpoint window", 64),
    window_start: value.window_start === null
      ? null
      : reqDate(value.window_start, "checkpoint window start"),
    window_end: value.window_end === null
      ? null
      : reqDate(value.window_end, "checkpoint window end"),
    mode: reqString(value.mode, "checkpoint mode", 32),
    completed_query_keys: stringArray(
      value.completed_query_keys ?? [],
      "completed query keys",
      10000,
      300,
    ),
    started_at: reqIso(value.started_at, "checkpoint started at"),
  };
}

function validateQueue(value: unknown) {
  if (!Array.isArray(value) || value.length > 1000) {
    fail(400, "queue must be an array");
  }
  return value.map((entry) => {
    if (!isRecord(entry)) fail(400, "queue entry must be an object");
    allowKeys(
      entry,
      new Set([
        "day", "topic", "query", "slice_start", "slice_end",
        "attempts", "last_error",
      ]),
      "queue entry",
    );
    return {
      day: reqDate(entry.day, "queue day"),
      topic: reqString(entry.topic, "queue topic", 64),
      query: reqString(entry.query, "queue query", 300),
      slice_start: optStringOrNull(entry.slice_start, "queue slice start", 64),
      slice_end: optStringOrNull(entry.slice_end, "queue slice end", 64),
      attempts: boundedInt(entry.attempts, "queue attempts", 0, 100, 0),
      last_error: optStringOrNull(entry.last_error, "queue last error", 1000),
    };
  });
}

function validateRunFields(value: unknown, label: string): Document {
  if (!isRecord(value)) fail(400, `${label} must be an object`);
  allowKeys(value, RUN_FIELDS, label);
  const clean: Document = {};
  for (const [key, fieldValue] of Object.entries(value)) {
    if (key === "warnings") {
      clean[key] = stringArray(fieldValue, "warnings", 500, 1000);
    } else if (key === "licenses" || key === "topics") {
      clean[key] = stringArray(fieldValue, key, 100, 100);
    } else if (
      typeof fieldValue === "string" ||
      typeof fieldValue === "number" ||
      fieldValue === null
    ) {
      if (typeof fieldValue === "string" && fieldValue.length > 1000) {
        fail(400, `${key} is too long`);
      }
      if (typeof fieldValue === "number" && !Number.isFinite(fieldValue)) {
        fail(400, `${key} must be finite`);
      }
      clean[key] = fieldValue;
    } else {
      fail(400, `${key} has an unsupported type`);
    }
  }
  return clean;
}

function validateRepo(value: unknown): Document {
  if (!isRecord(value)) fail(400, "repo must be an object");
  allowKeys(value, REPO_FIELDS, "repo");
  const repoId = value.repo_id;
  if (typeof repoId !== "number" || !Number.isInteger(repoId) || repoId <= 0) {
    fail(400, "repo_id must be a positive integer");
  }
  const clean: Document = { repo_id: repoId };
  const numberFields = new Set([
    "languages_count", "stars", "forks", "watchers", "open_issues", "size_kb",
  ]);
  const boolFields = new Set([
    "is_fork", "is_archived", "is_disabled", "has_wiki", "has_issues",
    "has_discussions",
  ]);
  for (const field of MUTABLE_FIELDS) {
    const fieldValue = value[field];
    if (field === "topics") {
      clean[field] = stringArray(fieldValue ?? [], "topics", 100, 100);
    } else if (field === "license") {
      if (!isRecord(fieldValue)) fail(400, "license must be an object");
      allowKeys(fieldValue, new Set(["key", "spdx_id", "name"]), "license");
      clean[field] = {
        key: optStringOrNull(fieldValue.key, "license key", 100),
        spdx_id: optStringOrNull(fieldValue.spdx_id, "license spdx id", 100),
        name: optStringOrNull(fieldValue.name, "license name", 300),
      };
    } else if (numberFields.has(field)) {
      if (typeof fieldValue !== "number" || !Number.isFinite(fieldValue)) {
        fail(400, `${field} must be a number`);
      }
      clean[field] = fieldValue;
    } else if (boolFields.has(field)) {
      if (typeof fieldValue !== "boolean") fail(400, `${field} must be a boolean`);
      clean[field] = fieldValue;
    } else {
      clean[field] = optStringOrNull(fieldValue, field, 5000);
    }
  }
  clean.matched_topics = stringArray(
    value.matched_topics ?? [], "matched topics", 100, 100,
  );
  clean.matched_queries = stringArray(
    value.matched_queries ?? [], "matched queries", 100, 300,
  );
  return clean;
}

const SNAPSHOTS_COLL = "repo_snapshots";

/** Refresh tiers. Hot repos daily, rising every three days, rest weekly. */
function refreshIntervalDays(stars: number): number {
  if (stars >= 100) return 1;
  if (stars >= 10) return 3;
  return 7;
}

function refreshPriority(stars: number): number {
  if (stars >= 100) return 0;
  if (stars >= 10) return 1;
  return 2;
}

function nextRefreshAt(
  timestamp: string,
  stars: number,
  spreadSeed?: number,
): string {
  const interval = refreshIntervalDays(stars);
  const offset =
    spreadSeed === undefined ? interval : Math.abs(spreadSeed) % interval;
  const base = Date.parse(timestamp);
  const start = Number.isNaN(base) ? Date.now() : base;
  return new Date(start + offset * 86400000).toISOString();
}

function numberOrZero(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

/**
 * Baseline fields for a stored repo that has none yet. A repo captured once
 * has first_seen_at equal to last_seen_at, so its stored stars are the
 * listing stars. A repo captured more than once only proves the last
 * capture, and the source label says so.
 */
function baselineFieldsFor(existing: Document, fallbackAt: string): Document {
  const first = typeof existing.first_seen_at === "string"
    ? existing.first_seen_at
    : null;
  const last = typeof existing.last_seen_at === "string"
    ? existing.last_seen_at
    : null;
  const singleCapture = first !== null && first === last;
  return {
    initial_stars: numberOrZero(existing.stars),
    initial_forks: numberOrZero(existing.forks),
    baseline_at: singleCapture ? first : last ?? first ?? fallbackAt,
    baseline_source: singleCapture ? "listing" : "last_capture",
  };
}

function snapshotOp(
  repoId: number,
  at: string,
  stars: number,
  forks: number,
  kind: "baseline" | "refresh",
) {
  const id = kind === "baseline"
    ? `baseline:${repoId}`
    : `snap:${repoId}:${at.slice(0, 10)}`;
  return {
    updateOne: {
      filter: { _id: id as never },
      update: {
        $set: { repo_id: repoId, at, stars, forks, kind },
        $setOnInsert: { _id: id },
      },
      upsert: true,
    },
  };
}

async function writeSnapshots(db: Db, ops: ReturnType<typeof snapshotOp>[]) {
  if (ops.length === 0) return 0;
  const result = await db
    .collection(SNAPSHOTS_COLL)
    .bulkWrite(ops, { ordered: false });
  return (result.upsertedCount ?? 0) + (result.modifiedCount ?? 0);
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

async function ensureIndexes(db: Db) {
  const repos = db.collection("repos");
  await repos.createIndex({ stars: -1, repo_id: 1 }, { name: "stars_repo" });
  await repos.createIndex({ created_at: -1, repo_id: 1 }, { name: "created_repo" });
  await repos.createIndex({ forks: -1, repo_id: 1 }, { name: "forks_repo" });
  await repos.createIndex({ updated_at: -1, repo_id: 1 }, { name: "updated_repo" });
  await repos.createIndex({ repo_id: 1 }, { name: "repo_id_unique", unique: true });
  await repos.createIndex(
    { language: 1, stars: -1, repo_id: 1 },
    { name: "language_stars_repo" },
  );
  await repos.createIndex(
    { "license.spdx_id": 1, stars: -1, repo_id: 1 },
    { name: "license_stars_repo" },
  );
  await repos.createIndex(
    { topics: 1, stars: -1, repo_id: 1 },
    { name: "topics_stars_repo" },
  );
  await repos.createIndex({ last_run_date: 1 }, { name: "last_run_date" });
  await repos.createIndex(
    { last_run_date: 1, "license.spdx_id": 1 },
    { name: "run_license" },
  );
  await repos.createIndex(
    { full_name: "text", description: "text", topics: "text" },
    {
      name: "repo_text",
      weights: { full_name: 10, topics: 5, description: 1 },
      default_language: "english",
      language_override: "text_language",
    },
  );
  await repos.createIndex(
    { first_seen_at: -1, repo_id: 1 },
    { name: "listed_repo" },
  );
  await repos.createIndex(
    { baseline_source: 1, growth_stars: -1, repo_id: 1 },
    { name: "baseline_growth_repo" },
  );
  await repos.createIndex(
    { refresh_priority: 1, next_refresh_at: 1, stars: -1, repo_id: 1 },
    { name: "refresh_queue" },
  );
  await db.collection(SNAPSHOTS_COLL).createIndex(
    { repo_id: 1, at: -1 },
    { name: "repo_snapshot_at" },
  );
  await db.collection("runs").createIndex(
    { started_at: -1 },
    { name: "started_at" },
  );
  return { ok: true };
}

async function report(db: Db, payload: Record<string, unknown>) {
  const recentDays = boundedInt(payload.recent_days, "recent days", 1, 365, 30);
  const top = boundedInt(payload.top, "top", 1, 100, 20);
  const repos = db.collection("repos");
  const runs = db.collection("runs");
  const cutoff = new Date(Date.now() - recentDays * 86400000).toISOString();
  const match = { created_at: { $gte: cutoff } };

  const [
    totalRepos,
    recentCount,
    topRepos,
    lastRun,
    runsRecorded,
    state,
    newestCreated,
    newestRunDate,
  ] = await Promise.all([
    repos.estimatedDocumentCount(),
    repos.countDocuments(match),
    repos
      .find(match, {
        projection: {
          _id: 0,
          full_name: 1,
          stars: 1,
          language: 1,
          license: 1,
          topics: 1,
          description: 1,
          html_url: 1,
        },
      })
      .sort({ stars: -1 })
      .limit(top)
      .toArray(),
    runs.findOne({}, { sort: { started_at: -1 } }),
    runs.countDocuments({}),
    stateRead(db),
    repos.findOne(
      { created_at: { $exists: true } },
      { sort: { created_at: -1 }, projection: { _id: 0, created_at: 1 } },
    ),
    repos.findOne(
      { last_run_date: { $exists: true } },
      { sort: { last_run_date: -1 }, projection: { _id: 0, last_run_date: 1 } },
    ),
  ]);

  return {
    total_repos: totalRepos,
    newest_created_at: newestCreated?.created_at ?? null,
    newest_last_run_date: newestRunDate?.last_run_date ?? null,
    recent_days: recentDays,
    recent_count: recentCount,
    top_repos: topRepos.map((repo) => ({
      full_name: repo.full_name ?? null,
      stars: repo.stars ?? null,
      language: repo.language ?? null,
      license: repo.license?.spdx_id ?? null,
      topics: repo.topics ?? [],
      description: repo.description ?? null,
      html_url: repo.html_url ?? null,
    })),
    last_run: lastRun
      ? {
          window: lastRun.window ?? null,
          status: lastRun.status ?? null,
          repos_new: lastRun.repos_new ?? null,
          finished_at: lastRun.finished_at ?? null,
          warnings_count: Array.isArray(lastRun.warnings)
            ? lastRun.warnings.length
            : 0,
        }
      : null,
    runs_recorded: runsRecorded,
    collector_state: {
      watermark_date: state.watermark_date,
      retry_queue_size: Array.isArray(state.retry_queue)
        ? state.retry_queue.length
        : 0,
      in_progress_window: state.in_progress?.window ?? null,
      locked: Boolean(state.lock_owner),
      lock_expires_at: state.lock_expires_at,
    },
  };
}

const AUDIT_PROJECTION = {
  _id: 0,
  repo_id: 1,
  node_id: 1,
  full_name: 1,
  name: 1,
  html_url: 1,
  stars: 1,
  forks: 1,
  created_at: 1,
  first_seen_at: 1,
  last_seen_at: 1,
  last_refreshed_at: 1,
  next_refresh_at: 1,
  initial_stars: 1,
  initial_forks: 1,
  baseline_at: 1,
  baseline_source: 1,
  growth_stars: 1,
  availability: 1,
  topics: 1,
  language: 1,
} as const;

/** Read only audit of capture history and baseline coverage. */
async function auditBaselines(db: Db, payload: Record<string, unknown>) {
  const term = payload.name_contains === undefined
    ? "ponytail"
    : reqString(payload.name_contains, "name contains", 64);
  const now = new Date().toISOString();
  const repos = db.collection("repos");

  const [summaryRows, bucketRows, matches, topGrowth, snapshots] =
    await Promise.all([
      repos
        .aggregate([
          {
            $group: {
              _id: null,
              total: { $sum: 1 },
              single_capture: {
                $sum: {
                  $cond: [
                    {
                      $and: [
                        { $eq: [{ $type: "$first_seen_at" }, "string"] },
                        { $eq: ["$first_seen_at", "$last_seen_at"] },
                      ],
                    },
                    1,
                    0,
                  ],
                },
              },
              missing_first_seen: {
                $sum: { $cond: [{ $eq: [{ $type: "$first_seen_at" }, "missing"] }, 1, 0] },
              },
              missing_last_seen: {
                $sum: { $cond: [{ $eq: [{ $type: "$last_seen_at" }, "missing"] }, 1, 0] },
              },
              baseline_missing: {
                $sum: { $cond: [{ $eq: [{ $type: "$initial_stars" }, "missing"] }, 1, 0] },
              },
              baseline_listing: {
                $sum: { $cond: [{ $eq: ["$baseline_source", "listing"] }, 1, 0] },
              },
              baseline_last_capture: {
                $sum: { $cond: [{ $eq: ["$baseline_source", "last_capture"] }, 1, 0] },
              },
              hot: { $sum: { $cond: [{ $gte: ["$stars", 100] }, 1, 0] } },
              rising: {
                $sum: {
                  $cond: [
                    { $and: [{ $gte: ["$stars", 10] }, { $lt: ["$stars", 100] }] },
                    1,
                    0,
                  ],
                },
              },
              long_tail: { $sum: { $cond: [{ $lt: ["$stars", 10] }, 1, 0] } },
              refreshed: {
                $sum: {
                  $cond: [{ $ne: [{ $type: "$last_refreshed_at" }, "missing"] }, 1, 0],
                },
              },
              due_refresh: {
                $sum: {
                  $cond: [
                    {
                      $or: [
                        { $eq: [{ $type: "$next_refresh_at" }, "missing"] },
                        { $lte: ["$next_refresh_at", now] },
                      ],
                    },
                    1,
                    0,
                  ],
                },
              },
              unavailable: {
                $sum: { $cond: [{ $eq: ["$availability", "unavailable"] }, 1, 0] },
              },
            },
          },
        ])
        .toArray(),
      repos
        .aggregate([
          {
            $bucket: {
              groupBy: "$stars",
              boundaries: [0, 1, 2, 10, 100, 1000, 10000, 10000000],
              default: "other",
              output: { count: { $sum: 1 } },
            },
          },
        ])
        .toArray(),
      repos
        .find(
          {
            $or: [
              { full_name: { $regex: escapeRegExp(term), $options: "i" } },
              { name: { $regex: escapeRegExp(term), $options: "i" } },
            ],
          },
          { projection: AUDIT_PROJECTION },
        )
        .sort({ stars: -1 })
        .limit(20)
        .toArray(),
      repos
        .find(
          { baseline_source: "listing", growth_stars: { $gt: 0 } },
          { projection: AUDIT_PROJECTION },
        )
        .sort({ growth_stars: -1, repo_id: 1 })
        .limit(10)
        .toArray(),
      db.collection(SNAPSHOTS_COLL).estimatedDocumentCount(),
    ]);

  const summary = summaryRows[0] ?? {};
  const total = numberOrZero(summary.total);
  const single = numberOrZero(summary.single_capture);
  const bucketLabels: Record<string, string> = {
    "0": "0 stars",
    "1": "1 star",
    "2": "2 to 9 stars",
    "10": "10 to 99 stars",
    "100": "100 to 999 stars",
    "1000": "1000 to 9999 stars",
    "10000": "10000 or more stars",
    other: "other",
  };
  return {
    generated_at: now,
    total_repos: total,
    single_capture: single,
    multi_capture: Math.max(0, total - single),
    missing_first_seen: numberOrZero(summary.missing_first_seen),
    missing_last_seen: numberOrZero(summary.missing_last_seen),
    baseline_missing: numberOrZero(summary.baseline_missing),
    baseline_listing: numberOrZero(summary.baseline_listing),
    baseline_last_capture: numberOrZero(summary.baseline_last_capture),
    tiers: {
      hot_stars_100_plus: numberOrZero(summary.hot),
      rising_stars_10_to_99: numberOrZero(summary.rising),
      long_tail_under_10: numberOrZero(summary.long_tail),
    },
    refreshed: numberOrZero(summary.refreshed),
    never_refreshed: Math.max(0, total - numberOrZero(summary.refreshed)),
    due_refresh: numberOrZero(summary.due_refresh),
    unavailable: numberOrZero(summary.unavailable),
    snapshots,
    stars_buckets: bucketRows.map((row) => ({
      label: bucketLabels[String(row._id)] ?? String(row._id),
      count: numberOrZero(row.count),
    })),
    name_contains: term,
    matches,
    top_growth: topGrowth,
  };
}

/**
 * Freeze baselines for repos that have none. Batched and resumable: each
 * call fills at most limit repos and reports how many remain. Existing
 * baselines are never touched.
 */
async function freezeBaselines(db: Db, payload: Record<string, unknown>) {
  const limit = boundedInt(payload.limit, "limit", 1, 5000, 2000);
  const now = new Date().toISOString();
  const repos = db.collection("repos");
  const batch = await repos
    .find(
      { initial_stars: { $exists: false } },
      {
        projection: {
          repo_id: 1,
          stars: 1,
          forks: 1,
          first_seen_at: 1,
          last_seen_at: 1,
          availability: 1,
        },
      },
    )
    .sort({ repo_id: 1 })
    .limit(limit)
    .toArray();

  let listing = 0;
  let lastCapture = 0;
  const ops = batch.map((doc) => {
    const baseline = baselineFieldsFor(doc, now);
    if (baseline.baseline_source === "listing") listing += 1;
    else lastCapture += 1;
    const stars = numberOrZero(doc.stars);
    const set: Document = {
      ...baseline,
      growth_stars: 0,
      refresh_priority: refreshPriority(stars),
      next_refresh_at: nextRefreshAt(now, stars, numberOrZero(doc.repo_id)),
    };
    if (typeof doc.availability !== "string") set.availability = "active";
    return {
      updateOne: {
        filter: { _id: doc._id, initial_stars: { $exists: false } },
        update: { $set: set },
      },
    };
  });
  let processed = 0;
  if (ops.length > 0) {
    const result = await repos.bulkWrite(ops, { ordered: false });
    processed = result.modifiedCount ?? 0;
  }
  const snapshots = await writeSnapshots(
    db,
    batch.map((doc) => {
      const baseline = baselineFieldsFor(doc, now);
      return snapshotOp(
        numberOrZero(doc.repo_id),
        String(baseline.baseline_at),
        numberOrZero(baseline.initial_stars),
        numberOrZero(baseline.initial_forks),
        "baseline",
      );
    }),
  );
  const remaining = await repos.countDocuments({
    initial_stars: { $exists: false },
  });
  return {
    processed,
    batch_size: batch.length,
    listing,
    last_capture: lastCapture,
    snapshots_written: snapshots,
    remaining_missing: remaining,
  };
}

/** Prioritised refresh queue: hot tier first, then earliest due. */
async function refreshQueue(db: Db, payload: Record<string, unknown>) {
  const limit = boundedInt(payload.limit, "limit", 1, 500, 100);
  const minStars = boundedInt(payload.min_stars, "min stars", 0, 10000000, 0);
  const dueOnly = payload.due_only === undefined ? true : payload.due_only;
  if (typeof dueOnly !== "boolean") fail(400, "due_only must be a boolean");
  const now = payload.now === undefined
    ? new Date().toISOString()
    : reqIso(payload.now, "now");
  const fullName = payload.full_name === undefined
    ? null
    : reqString(payload.full_name, "full name", 300);

  const match: Document = {};
  if (fullName) match.full_name = fullName;
  if (minStars > 0) match.stars = { $gte: minStars };
  if (dueOnly && !fullName) {
    match.$or = [
      { next_refresh_at: { $exists: false } },
      { next_refresh_at: { $lte: now } },
    ];
  }
  const rows = await db
    .collection("repos")
    .aggregate([
      { $match: match },
      {
        $addFields: {
          _priority: {
            $ifNull: [
              "$refresh_priority",
              {
                $cond: [
                  { $gte: ["$stars", 100] },
                  0,
                  { $cond: [{ $gte: ["$stars", 10] }, 1, 2] },
                ],
              },
            ],
          },
        },
      },
      { $sort: { _priority: 1, next_refresh_at: 1, stars: -1, repo_id: 1 } },
      { $limit: limit },
      { $unset: "_priority" },
      { $project: AUDIT_PROJECTION },
    ])
    .toArray();
  return { generated_at: now, count: rows.length, repos: rows };
}

const MAX_EXPORT_LIMIT = 2000;

/**
 * Read only export of repo text for embedding, cursor paginated by the
 * unique repo_id index. Narrow fields only. Stars and created_at ride
 * along as vector store payload filters; they are never embedded.
 * Availability defaults to active for older documents that predate the
 * field. Fetching one extra row tells the caller whether more pages exist.
 */
async function exportReposText(db: Db, payload: Record<string, unknown>) {
  allowKeys(payload, new Set(["after_repo_id", "limit"]), "export payload");

  let afterRepoId = 0;
  if (payload.after_repo_id !== undefined && payload.after_repo_id !== null) {
    const cursor = payload.after_repo_id;
    if (typeof cursor !== "number" || !Number.isInteger(cursor) || cursor < 0) {
      fail(400, "after_repo_id must be a non negative integer cursor");
    }
    afterRepoId = cursor;
  }

  let limit = 500;
  if (payload.limit !== undefined) {
    if (typeof payload.limit !== "number" || !Number.isInteger(payload.limit)) {
      fail(400, "limit must be an integer");
    }
    limit = Math.min(Math.max(payload.limit, 1), MAX_EXPORT_LIMIT);
  }

  const docs = await db
    .collection("repos")
    .find(
      { repo_id: { $gt: afterRepoId } },
      {
        projection: {
          _id: 0,
          repo_id: 1,
          full_name: 1,
          description: 1,
          topics: 1,
          matched_topics: 1,
          language: 1,
          availability: 1,
          stars: 1,
          created_at: 1,
        },
      },
    )
    .sort({ repo_id: 1 })
    .limit(limit + 1)
    .toArray();

  const hasMore = docs.length > limit;
  const page = hasMore ? docs.slice(0, limit) : docs;
  const textOrNull = (value: unknown) =>
    typeof value === "string" ? value : null;
  const stringList = (value: unknown) =>
    Array.isArray(value)
      ? value.filter((item): item is string => typeof item === "string")
      : [];
  const rows = page.map((doc) => ({
    repo_id: doc.repo_id,
    full_name: textOrNull(doc.full_name),
    description: textOrNull(doc.description),
    topics: stringList(doc.topics),
    matched_topics: stringList(doc.matched_topics),
    language: textOrNull(doc.language),
    availability:
      doc.availability === "unavailable" ? "unavailable" : "active",
    stars: numberOrZero(doc.stars),
    created_at: textOrNull(doc.created_at),
  }));

  return {
    count: rows.length,
    rows,
    next_cursor: hasMore ? rows[rows.length - 1].repo_id : null,
    has_more: hasMore,
  };
}

/**
 * Apply refreshed GitHub facts. Baseline fields and first_seen_at are never
 * written here, except that a repo still missing a baseline gets one frozen
 * from its stored values before the new facts land.
 */
async function reposRefresh(db: Db, payload: Record<string, unknown>) {
  if (!Array.isArray(payload.repos) || payload.repos.length > MAX_REPO_BATCH) {
    fail(400, "repos batch is too large");
  }
  const timestamp = reqIso(payload.timestamp, "timestamp");
  const entries = payload.repos.map((entry) => {
    if (!isRecord(entry)) fail(400, "refresh entry must be an object");
    allowKeys(entry, new Set(["repo_id", "availability", "doc"]), "refresh entry");
    const repoId = entry.repo_id;
    if (typeof repoId !== "number" || !Number.isInteger(repoId) || repoId <= 0) {
      fail(400, "repo_id must be a positive integer");
    }
    const availability = entry.availability ?? "active";
    if (availability !== "active" && availability !== "unavailable") {
      fail(400, "availability is invalid");
    }
    const doc = availability === "active" ? validateRepo(entry.doc) : null;
    if (doc && doc.repo_id !== repoId) fail(400, "doc repo_id does not match");
    return { repoId, availability, doc };
  });
  if (entries.length === 0) {
    return { updated: 0, unavailable: 0, missing: 0, renamed: 0, snapshots: 0 };
  }

  const repos = db.collection("repos");
  const existingRows = await repos
    .find(
      { repo_id: { $in: entries.map((entry) => entry.repoId) } },
      {
        projection: {
          repo_id: 1,
          full_name: 1,
          stars: 1,
          forks: 1,
          first_seen_at: 1,
          last_seen_at: 1,
          initial_stars: 1,
        },
      },
    )
    .toArray();
  const existingById = new Map(
    existingRows.map((row) => [numberOrZero(row.repo_id), row]),
  );

  const ops: Document[] = [];
  const snapshotOps: ReturnType<typeof snapshotOp>[] = [];
  let missing = 0;
  let unavailable = 0;
  let renamed = 0;
  for (const entry of entries) {
    const existing = existingById.get(entry.repoId);
    if (!existing) {
      missing += 1;
      continue;
    }
    if (entry.availability === "unavailable" || !entry.doc) {
      unavailable += 1;
      ops.push({
        updateOne: {
          filter: { repo_id: entry.repoId },
          update: {
            $set: {
              availability: "unavailable",
              last_refreshed_at: timestamp,
              refresh_priority: 2,
              next_refresh_at: new Date(
                Date.parse(timestamp) + 7 * 86400000,
              ).toISOString(),
            },
          },
        },
      });
      continue;
    }
    const doc = entry.doc;
    if (existing.full_name && doc.full_name !== existing.full_name) renamed += 1;
    const mutable: Document = {};
    for (const field of MUTABLE_FIELDS) {
      if (field === "last_run_date") continue;
      mutable[field] = doc[field];
    }
    const set: Document = {
      ...mutable,
      availability: "active",
      last_seen_at: timestamp,
      last_refreshed_at: timestamp,
      refresh_priority: refreshPriority(numberOrZero(doc.stars)),
      next_refresh_at: nextRefreshAt(timestamp, numberOrZero(doc.stars)),
    };
    if (typeof existing.initial_stars === "number") {
      set.growth_stars = numberOrZero(doc.stars) - existing.initial_stars;
    } else {
      const baseline = baselineFieldsFor(existing, timestamp);
      Object.assign(set, baseline);
      set.growth_stars =
        numberOrZero(doc.stars) - numberOrZero(baseline.initial_stars);
      snapshotOps.push(
        snapshotOp(
          entry.repoId,
          String(baseline.baseline_at),
          numberOrZero(baseline.initial_stars),
          numberOrZero(baseline.initial_forks),
          "baseline",
        ),
      );
    }
    if (numberOrZero(doc.stars) !== numberOrZero(existing.stars)) {
      snapshotOps.push(
        snapshotOp(
          entry.repoId,
          timestamp,
          numberOrZero(doc.stars),
          numberOrZero(doc.forks),
          "refresh",
        ),
      );
    }
    ops.push({
      updateOne: {
        filter: { repo_id: entry.repoId },
        update: { $set: set },
      },
    });
  }

  let updated = 0;
  if (ops.length > 0) {
    const result = await repos.bulkWrite(ops as never, { ordered: false });
    updated = result.modifiedCount ?? 0;
  }
  const snapshots = await writeSnapshots(db, snapshotOps);
  return {
    updated,
    unavailable,
    missing,
    renamed,
    snapshots,
    touched: ops.length,
  };
}

/**
 * Remove repos added by the first breakout sweep on 15 Dec 2026.
 *
 * That sweep upserted with touch_last_run_date off, so repos it inserted
 * have a first_seen_at on 15 Dec 2026 and no last_run_date field at all.
 * Discovery inserts always carry last_run_date, so the pair identifies
 * exactly the sweep additions. Dry run returns the full id list for an
 * audit record. A real run refuses to delete unless the live count
 * matches the expected count the caller verified from the dry run.
 */
async function breakoutRemoval(db: Db, payload: Record<string, unknown>) {
  const dryRun = payload.dry_run === undefined ? true : payload.dry_run;
  if (typeof dryRun !== "boolean") fail(400, "dry_run must be a boolean");
  const expected = payload.expected_count;
  if (!dryRun && (typeof expected !== "number" || !Number.isInteger(expected) || expected <= 0)) {
    fail(400, "expected_count must be a positive integer for a real removal");
  }
  const repos = db.collection("repos");
  const window = {
    first_seen_at: { $gte: "2026-12-15T00:00:00.000Z", $lt: "2026-12-16T00:00:00.000Z" },
  };
  const criterion = { ...window, last_run_date: { $exists: false } };
  const [rows, discoverySameWindow, totalBefore] = await Promise.all([
    repos
      .find(criterion, {
        projection: {
          _id: 0,
          repo_id: 1,
          full_name: 1,
          stars: 1,
          created_at: 1,
          first_seen_at: 1,
          baseline_source: 1,
          collected_via: 1,
        },
      })
      .sort({ stars: -1, repo_id: 1 })
      .toArray(),
    repos.countDocuments({ ...window, last_run_date: { $exists: true } }),
    repos.estimatedDocumentCount(),
  ]);
  const ids = rows.map((row) => numberOrZero(row.repo_id));
  const result: Record<string, unknown> = {
    dry_run: dryRun,
    criterion:
      "first_seen_at on 2026-12-15 UTC and last_run_date missing (breakout inserts skip last_run_date, discovery inserts always set it)",
    count: rows.length,
    discovery_listed_same_window: discoverySameWindow,
    total_before: totalBefore,
    sample: rows.slice(0, 10),
    repos: rows.map((row) => ({ repo_id: row.repo_id, full_name: row.full_name })),
  };
  if (dryRun) return result;
  if (rows.length !== expected) {
    fail(409, `breakout removal count ${rows.length} does not match expected ${expected}, nothing deleted`);
  }
  let snapshotsDeleted = 0;
  let reposDeleted = 0;
  for (let i = 0; i < ids.length; i += 200) {
    const batch = ids.slice(i, i + 200);
    const snap = await db.collection(SNAPSHOTS_COLL).deleteMany({ repo_id: { $in: batch } });
    snapshotsDeleted += snap.deletedCount ?? 0;
    const del = await repos.deleteMany({ repo_id: { $in: batch } });
    reposDeleted += del.deletedCount ?? 0;
  }
  result.snapshots_deleted = snapshotsDeleted;
  result.repos_deleted = reposDeleted;
  result.total_after = await repos.estimatedDocumentCount();
  return result;
}

async function handleAction(
  db: Db,
  action: string,
  payload: Record<string, unknown>,
): Promise<unknown> {
  switch (action) {
    case "ping": {
      await db.command({ ping: 1 });
      return { ok: true };
    }
    case "ensure_indexes":
      return ensureIndexes(db);
    case "state_ensure":
      return { state: await stateEnsure(db) };
    case "state_read":
      return { state: await stateRead(db) };
    case "state_acquire_lock": {
      const owner = reqOwner(payload);
      const expiresAt = reqIso(payload.lock_expires_at, "lock expires at");
      const now = reqIso(payload.now, "now");
      await stateEnsure(db);
      const updated = await db.collection("collector_state").findOneAndUpdate(
        {
          _id: STATE_ID as never,
          $or: [
            { lock_owner: null },
            { lock_expires_at: null },
            { lock_expires_at: { $lte: now } },
            { lock_owner: owner },
          ],
        },
        {
          $set: {
            lock_owner: owner,
            lock_expires_at: expiresAt,
            updated_at: now,
          },
        },
        { returnDocument: "after" },
      );
      if (updated) return { acquired: true, lock_expires_at: expiresAt };
      const current = await stateRead(db);
      return { acquired: false, lock_expires_at: current.lock_expires_at };
    }
    case "state_refresh_lock": {
      const owner = reqOwner(payload);
      return stateUpdate(
        db,
        owner,
        { lock_expires_at: reqIso(payload.lock_expires_at, "lock expires at") },
        reqIso(payload.now, "now"),
      );
    }
    case "state_release_lock": {
      const owner = reqOwner(payload);
      const now = reqIso(payload.now, "now");
      await db.collection("collector_state").updateOne(
        { _id: STATE_ID as never, lock_owner: owner },
        {
          $set: {
            lock_owner: null,
            lock_expires_at: null,
            updated_at: now,
          },
        },
      );
      return { ok: true };
    }
    case "state_set_in_progress": {
      const owner = reqOwner(payload);
      return stateUpdate(
        db,
        owner,
        { in_progress: validateCheckpoint(payload.checkpoint) },
        reqIso(payload.now, "now"),
      );
    }
    case "state_save_completed_keys": {
      const owner = reqOwner(payload);
      return stateUpdate(
        db,
        owner,
        {
          "in_progress.completed_query_keys": stringArray(
            payload.keys, "completed query keys", 10000, 300,
          ).sort(),
          lock_expires_at: reqIso(payload.lock_expires_at, "lock expires at"),
        },
        reqIso(payload.now, "now"),
      );
    }
    case "state_save_retry_queue": {
      const owner = reqOwner(payload);
      return stateUpdate(
        db,
        owner,
        { retry_queue: validateQueue(payload.queue) },
        reqIso(payload.now, "now"),
      );
    }
    case "state_set_watermark": {
      const owner = reqOwner(payload);
      const day = reqDate(payload.watermark_date, "watermark date");
      const now = reqIso(payload.now, "now");
      await assertOwner(db, owner);
      await db.collection("collector_state").updateOne(
        {
          _id: STATE_ID as never,
          lock_owner: owner,
          $or: [
            { watermark_date: null },
            { watermark_date: { $exists: false } },
            { watermark_date: { $lt: day } },
          ],
        },
        { $set: { watermark_date: day, updated_at: now } },
      );
      return { ok: true };
    }
    case "repair_start": {
      const [run, repo] = await Promise.all([
        db.collection("runs").findOne(
          { window_end: { $exists: true } },
          { sort: { window_end: -1 }, projection: { _id: 0, window_end: 1 } },
        ),
        db.collection("repos").findOne(
          { last_run_date: { $exists: true } },
          { sort: { last_run_date: -1 }, projection: { _id: 0, last_run_date: 1 } },
        ),
      ]);
      const candidates = [run?.window_end, repo?.last_run_date]
        .filter((value): value is string => typeof value === "string")
        .sort();
      return { repair_start: candidates.at(-1) ?? null };
    }
    case "run_insert": {
      const run = validateRunFields(payload.run, "run");
      const inserted = await db.collection("runs").insertOne(run);
      return { id: inserted.insertedId.toString() };
    }
    case "run_update": {
      const id = reqString(payload.id, "run id", 64);
      if (!ObjectId.isValid(id)) fail(400, "run id is invalid");
      const fields = validateRunFields(payload.fields, "run fields");
      await db.collection("runs").updateOne(
        { _id: new ObjectId(id) },
        { $set: fields },
      );
      return { ok: true };
    }
    case "repos_upsert": {
      if (!Array.isArray(payload.repos) || payload.repos.length > MAX_REPO_BATCH) {
        fail(400, "repos batch is too large");
      }
      const topic = reqString(payload.topic, "topic", 64);
      const query = reqString(payload.query, "query", 300);
      const collectedVia = reqString(payload.collected_via, "collected via", 100);
      const timestamp = reqIso(payload.timestamp, "timestamp");
      const touchLastRunDate = payload.touch_last_run_date === undefined
        ? true
        : payload.touch_last_run_date;
      if (typeof touchLastRunDate !== "boolean") {
        fail(400, "touch_last_run_date must be a boolean");
      }
      const docs = payload.repos.map(validateRepo);
      if (docs.length === 0) {
        return { repos_touched: 0, repos_new: 0, touched_ids: [], warnings: [] };
      }
      const repos = db.collection("repos");
      const existingRows = await repos
        .find(
          { repo_id: { $in: docs.map((doc) => doc.repo_id) } },
          {
            projection: {
              repo_id: 1,
              stars: 1,
              forks: 1,
              first_seen_at: 1,
              last_seen_at: 1,
              initial_stars: 1,
            },
          },
        )
        .toArray();
      const existingById = new Map(
        existingRows.map((row) => [numberOrZero(row.repo_id), row]),
      );
      const snapshotOps: ReturnType<typeof snapshotOp>[] = [];
      const operations = docs.map((doc) => {
        const mutable: Document = {};
        for (const field of MUTABLE_FIELDS) {
          if (field === "last_run_date" && !touchLastRunDate) continue;
          mutable[field] = doc[field];
        }
        const existing = existingById.get(numberOrZero(doc.repo_id));
        const set: Document = {
          ...mutable,
          availability: "active",
          last_seen_at: timestamp,
          refresh_priority: refreshPriority(numberOrZero(doc.stars)),
          next_refresh_at: nextRefreshAt(timestamp, numberOrZero(doc.stars)),
        };
        const setOnInsert: Document = {
          repo_id: doc.repo_id,
          first_seen_at: timestamp,
          collected_via: collectedVia,
        };
        if (!existing) {
          set.growth_stars = 0;
          setOnInsert.initial_stars = numberOrZero(doc.stars);
          setOnInsert.initial_forks = numberOrZero(doc.forks);
          setOnInsert.baseline_at = timestamp;
          setOnInsert.baseline_source = "listing";
        } else if (typeof existing.initial_stars === "number") {
          set.growth_stars = numberOrZero(doc.stars) - existing.initial_stars;
          if (numberOrZero(doc.stars) !== numberOrZero(existing.stars)) {
            snapshotOps.push(
              snapshotOp(
                numberOrZero(doc.repo_id),
                timestamp,
                numberOrZero(doc.stars),
                numberOrZero(doc.forks),
                "refresh",
              ),
            );
          }
        } else {
          const baseline = baselineFieldsFor(existing, timestamp);
          Object.assign(set, baseline);
          set.growth_stars =
            numberOrZero(doc.stars) - numberOrZero(baseline.initial_stars);
          snapshotOps.push(
            snapshotOp(
              numberOrZero(doc.repo_id),
              String(baseline.baseline_at),
              numberOrZero(baseline.initial_stars),
              numberOrZero(baseline.initial_forks),
              "baseline",
            ),
          );
          if (numberOrZero(doc.stars) !== numberOrZero(existing.stars)) {
            snapshotOps.push(
              snapshotOp(
                numberOrZero(doc.repo_id),
                timestamp,
                numberOrZero(doc.stars),
                numberOrZero(doc.forks),
                "refresh",
              ),
            );
          }
        }
        return {
          updateOne: {
            filter: { repo_id: doc.repo_id },
            update: {
              $set: set,
              $setOnInsert: setOnInsert,
              $addToSet: {
                matched_topics: { $each: [topic] },
                matched_queries: { $each: [query] },
              },
            },
            upsert: true,
          },
        };
      });
      let reposNew = 0;
      const warnings: string[] = [];
      try {
        const result = await repos.bulkWrite(operations, { ordered: false });
        reposNew = result.upsertedCount ?? 0;
        const upsertedIds = result.upsertedIds ?? {};
        for (const indexText of Object.keys(upsertedIds)) {
          const doc = docs[Number(indexText)];
          if (!doc) continue;
          snapshotOps.push(
            snapshotOp(
              numberOrZero(doc.repo_id),
              timestamp,
              numberOrZero(doc.stars),
              numberOrZero(doc.forks),
              "baseline",
            ),
          );
        }
      } catch (error) {
        const bulkError = error as {
          result?: { upsertedCount?: number };
          writeErrors?: unknown[];
        };
        reposNew = bulkError.result?.upsertedCount ?? 0;
        const errorCount = bulkError.writeErrors?.length ?? 1;
        warnings.push(`bulk_write reported ${errorCount} error(s) for '${query}'`);
      }
      let snapshots = 0;
      try {
        snapshots = await writeSnapshots(db, snapshotOps);
      } catch {
        warnings.push("snapshot write failed");
      }
      return {
        repos_touched: docs.length,
        repos_new: reposNew,
        touched_ids: docs.map((doc) => doc.repo_id),
        snapshots,
        warnings,
      };
    }
    case "existing_repo_ids": {
      if (!Array.isArray(payload.repo_ids) || payload.repo_ids.length > 1000) {
        fail(400, "repo_ids batch is too large");
      }
      const ids = payload.repo_ids.map((value) => {
        if (typeof value !== "number" || !Number.isInteger(value) || value <= 0) {
          fail(400, "repo_id must be a positive integer");
        }
        return value;
      });
      const rows = await db
        .collection("repos")
        .find({ repo_id: { $in: ids } }, { projection: { _id: 0, repo_id: 1 } })
        .toArray();
      return { repo_ids: rows.map((row) => row.repo_id) };
    }
    case "breakout_removal":
      return breakoutRemoval(db, payload);
    case "audit_baselines":
      return auditBaselines(db, payload);
    case "freeze_baselines":
      return freezeBaselines(db, payload);
    case "refresh_queue":
      return refreshQueue(db, payload);
    case "export_repos_text":
      return exportReposText(db, payload);
    case "repos_refresh":
      return reposRefresh(db, payload);
    case "report":
      return report(db, payload);
    default:
      fail(400, "unknown collector action");
  }
}

export async function POST(request: Request) {
  try {
    if (!authorized(request)) {
      return json({ ok: false, error: "invalid collector key" }, 401);
    }
    const text = await request.text();
    if (new TextEncoder().encode(text).length > MAX_BODY_BYTES) {
      return json({ ok: false, error: "request body is too large" }, 413);
    }
    let body: unknown;
    try {
      body = JSON.parse(text);
    } catch {
      return json({ ok: false, error: "request body must be JSON" }, 400);
    }
    if (!isRecord(body)) {
      return json({ ok: false, error: "request body must be an object" }, 400);
    }
    const action = reqString(body.action, "action", 64);
    const payload = payloadRecord(body.payload ?? {});
    const db = await getDb();
    const result = await handleAction(db, action, payload);
    return json({ ok: true, result });
  } catch (error) {
    if (error instanceof HttpError) {
      return json({ ok: false, error: error.message }, error.status);
    }
    return json({ ok: false, error: "collector request failed" }, 500);
  }
}
