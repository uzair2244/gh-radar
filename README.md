# GH Radar web

Next.js front end for GH Radar. A scheduled Muse collector collects new
public GitHub repositories each day and seeds MongoDB. This app reads MongoDB
on the server and serves the feed, guides, policy pages and JSON endpoint.

## Run it

```sh
npm install
cp .env.example .env.local
npm run dev
```

The dev port is 3100. Edit `MONGODB_URI` in `.env.local` before you start.
Keep real credentials out of git.

Production:

```sh
npm run build
npm start
```

## Environment

| Name | Purpose |
|---|---|
| `MONGODB_URI` | MongoDB connection string, kept secret |
| `MONGODB_DB` | Database name, defaults to `gh_radar` |
| `GH_RADAR_COLLECTOR_KEY` | Shared key for the protected collector seed API |
| `NEXT_PUBLIC_SITE_URL` | Public site address for canonical links, sitemap and robots |
| `NEXT_PUBLIC_ADSENSE_CLIENT_ID` | AdSense client id, blank until approval |
| `NEXT_PUBLIC_ADSENSE_SLOT_HOME` | AdSense slot id for the home feed, blank until approval |
| `NEXT_PUBLIC_ADSENSE_SLOT_GUIDE` | AdSense slot id for guide pages, blank until approval |
| `ADSENSE_PUBLISHER_ID` | Publisher id for the ads.txt route, blank until approval |

AdSense stays off while those values are blank. No publisher id is invented
in code. When approval arrives, set the values in the host env settings,
set `NEXT_PUBLIC_SITE_URL` to the custom domain, and redeploy.

## How it queries

`src/lib/queries.ts` owns database access. Filter values from the URL are
validated and clamped before they reach MongoDB.

Speed rules:

1. Common sorts fetch one indexed page first, then score only that page in
   TypeScript with the pure score function in `src/lib/scoring.ts`.
2. Potential sort scores matches in MongoDB, because the score decides the
   order. Its result is cached for five minutes.
3. Repo results cache for five minutes by normalised filters. Facets, bounds,
   stats, total count and run info cache for one hour.
4. Two or more unquoted search words use the MongoDB text index when it
   exists. A quoted phrase and a single token keep partial regex matching,
   so the start of a repo name still matches. If the text index is missing,
   search falls back to regex and retries the text path after an hour.

Required indexes are listed in `docs/INDEXES.md`. The collector creates
them through its index step. `scripts/indexes.mjs` can create them by hand when
`MONGODB_URI` is set in the shell.

## Collector seed API

The scheduled collector seeds through `POST /api/collector` over HTTPS, so
the MongoDB connection stays server side in the host env settings. Set
`GH_RADAR_COLLECTOR_KEY` in Vercel to a long random value. The collector
needs `GH_RADAR_SEED_URL` set to the public collector endpoint and
`GH_RADAR_COLLECTOR_KEY` set to the same value. The endpoint accepts narrow
typed actions only, checks the bearer key with a timing safe comparison,
and returns a not configured response while the key is blank.

Filters:

| Param | Meaning |
|---|---|
| `q` | Search text across name, description and topics |
| `language` | Comma separated list |
| `license` | Comma separated SPDX ids |
| `topic` | Comma separated list, all topics must match |
| `stars` | Minimum star count |
| `from` and `to` | Date bounds on creation date |
| `sort` | `stars`, `potential`, `newest`, `forks` or `updated` |
| `page` and `limit` | Paging, limit clamped from 1 to 96 |

Facet counts remove their own dimension, so picking one language does not
collapse every other language count to zero. `repo_id` is the sort tiebreaker
so paging stays stable.

## JSON endpoint

`GET /api/repos` returns the same data the page renders.

```sh
curl 'http://localhost:3100/api/repos?topic=mcp&language=Python&stars=50&limit=5'
curl 'http://localhost:3100/api/repos?facets=1'
```

Public responses carry cache headers. Errors are never cached.

## Layout

```text
src/
  app/            feed, guides, policy pages, sitemap, robots, ads.txt route
  components/     filter panel, repo card, footer, consent and ad slot
  lib/            queries, scoring, site settings, guides, types
docs/INDEXES.md   exact MongoDB indexes the collector should create
scripts/          manual index creation script
```
