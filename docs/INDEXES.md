# MongoDB indexes for GH Radar

Create these indexes on the `repos` collection. The collector should own
creation in its `ensure_indexes` step so a fresh database gets them before
the first daily run. The website reads only and never creates indexes.

## Sort and page indexes

```js
db.repos.createIndex({ stars: -1, repo_id: 1 }, { name: "stars_repo" })
db.repos.createIndex({ created_at: -1, repo_id: 1 }, { name: "created_repo" })
db.repos.createIndex({ forks: -1, repo_id: 1 }, { name: "forks_repo" })
db.repos.createIndex({ updated_at: -1, repo_id: 1 }, { name: "updated_repo" })
db.repos.createIndex({ repo_id: 1 }, { name: "repo_id_unique", unique: true })
```

## Filter and facet indexes

```js
db.repos.createIndex({ language: 1, stars: -1, repo_id: 1 }, { name: "language_stars_repo" })
db.repos.createIndex({ "license.spdx_id": 1, stars: -1, repo_id: 1 }, { name: "license_stars_repo" })
db.repos.createIndex({ topics: 1, stars: -1, repo_id: 1 }, { name: "topics_stars_repo" })
db.repos.createIndex({ last_run_date: 1 }, { name: "last_run_date" })
db.repos.createIndex({ last_run_date: 1, "license.spdx_id": 1 }, { name: "run_license" })
```

## Listing, growth and refresh indexes

```js
db.repos.createIndex({ first_seen_at: -1, repo_id: 1 }, { name: "listed_repo" })
db.repos.createIndex(
  { baseline_source: 1, growth_stars: -1, repo_id: 1 },
  { name: "baseline_growth_repo" },
)
db.repos.createIndex(
  { refresh_priority: 1, next_refresh_at: 1, stars: -1, repo_id: 1 },
  { name: "refresh_queue" },
)
db.repo_snapshots.createIndex(
  { repo_id: 1, at: -1 },
  { name: "repo_snapshot_at" },
)
```

## Text search index

Two or more unquoted search words use this index. A quoted phrase and a
single token keep partial regex matching, so repo name starts still match.

```js
db.repos.createIndex(
  { full_name: "text", description: "text", topics: "text" },
  {
    name: "repo_text",
    weights: { full_name: 10, topics: 5, description: 1 },
    default_language: "english",
    language_override: "text_language",
  },
)
```

## Runs index

```js
db.runs.createIndex({ started_at: -1 }, { name: "started_at" })
```

## Notes

1. The topics index is a multikey index because topics is an array.
2. The language override points at a field repos do not carry, because the
   existing language field holds programming language names. Without that,
   MongoDB treats values like Python as a text language override and
   rejects writes.
3. Only one text index can exist on a collection. Check for an older text
   index before creating `repo_text`.
4. Index builds on a live collection should run in a quiet window and be
   checked with `db.repos.getIndexes()` after creation.
