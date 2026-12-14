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
  "collector_version", "note",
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

  async function group(field: string) {
    return repos
      .aggregate([
        { $match: match },
        {
          $group: {
            _id: `$${field}`,
            count: { $sum: 1 },
            stars: { $sum: "$stars" },
          },
        },
        { $sort: { count: -1 } },
        { $limit: 12 },
      ])
      .toArray();
  }

  const [
    totalRepos,
    recentCount,
    byLicense,
    byLanguage,
    byTopic,
    topRepos,
    lastRun,
    runsRecorded,
    state,
    newestCreated,
    newestRunDate,
  ] = await Promise.all([
    repos.estimatedDocumentCount(),
    repos.countDocuments(match),
    group("license.spdx_id"),
    group("language"),
    group("topics"),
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
    by_license: byLicense,
    by_language: byLanguage,
    by_topic: byTopic,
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
      const docs = payload.repos.map(validateRepo);
      if (docs.length === 0) {
        return { repos_touched: 0, repos_new: 0, touched_ids: [], warnings: [] };
      }
      const operations = docs.map((doc) => {
        const mutable: Document = {};
        for (const field of MUTABLE_FIELDS) mutable[field] = doc[field];
        return {
          updateOne: {
            filter: { repo_id: doc.repo_id },
            update: {
              $set: { ...mutable, last_seen_at: timestamp },
              $setOnInsert: {
                repo_id: doc.repo_id,
                first_seen_at: timestamp,
                collected_via: collectedVia,
              },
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
        const result = await db
          .collection("repos")
          .bulkWrite(operations, { ordered: false });
        reposNew = result.upsertedCount ?? 0;
      } catch (error) {
        const bulkError = error as {
          result?: { upsertedCount?: number };
          writeErrors?: unknown[];
        };
        reposNew = bulkError.result?.upsertedCount ?? 0;
        const errorCount = bulkError.writeErrors?.length ?? 1;
        warnings.push(`bulk_write reported ${errorCount} error(s) for '${query}'`);
      }
      return {
        repos_touched: docs.length,
        repos_new: reposNew,
        touched_ids: docs.map((doc) => doc.repo_id),
        warnings,
      };
    }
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
