import { MongoClient } from "mongodb";

const uri = process.env.MONGODB_URI;
const dbName = process.env.MONGODB_DB ?? "gh_radar";

if (!uri) {
  console.error("Set MONGODB_URI before running this script.");
  process.exit(1);
}

const client = new MongoClient(uri, { serverSelectionTimeoutMS: 8000 });

try {
  await client.connect();
  const db = client.db(dbName);
  const repos = db.collection("repos");
  const specs = [
    [{ stars: -1, repo_id: 1 }, { name: "stars_repo" }],
    [{ created_at: -1, repo_id: 1 }, { name: "created_repo" }],
    [{ forks: -1, repo_id: 1 }, { name: "forks_repo" }],
    [{ updated_at: -1, repo_id: 1 }, { name: "updated_repo" }],
    [{ repo_id: 1 }, { name: "repo_id_unique", unique: true }],
    [{ language: 1, stars: -1, repo_id: 1 }, { name: "language_stars_repo" }],
    [{ "license.spdx_id": 1, stars: -1, repo_id: 1 }, { name: "license_stars_repo" }],
    [{ topics: 1, stars: -1, repo_id: 1 }, { name: "topics_stars_repo" }],
    [{ last_run_date: 1 }, { name: "last_run_date" }],
    [{ first_seen_at: -1, repo_id: 1 }, { name: "listed_repo" }],
    [
      { baseline_source: 1, growth_stars: -1, repo_id: 1 },
      { name: "baseline_growth_repo" },
    ],
    [
      { refresh_priority: 1, next_refresh_at: 1, stars: -1, repo_id: 1 },
      { name: "refresh_queue" },
    ],
    [{ last_run_date: 1, "license.spdx_id": 1 }, { name: "run_license" }],
    [
      { full_name: "text", description: "text", topics: "text" },
      {
        name: "repo_text",
        weights: { full_name: 10, topics: 5, description: 1 },
        default_language: "english",
        language_override: "text_language",
      },
    ],
  ];
  for (const [keys, options] of specs) {
    const name = await repos.createIndex(keys, options);
    console.log(`repos index ready: ${name}`);
  }
  const snapshotsName = await db
    .collection("repo_snapshots")
    .createIndex({ repo_id: 1, at: -1 }, { name: "repo_snapshot_at" });
  console.log(`repo_snapshots index ready: ${snapshotsName}`);
  const runsName = await db
    .collection("runs")
    .createIndex({ started_at: -1 }, { name: "started_at" });
  console.log(`runs index ready: ${runsName}`);
} finally {
  await client.close();
}
