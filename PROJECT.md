# TransitFlow — Project Summary

> **Architecture note.** The dataset platform — GTFS ingestion, the worker, the
> normalized schema, and the dataset workspace — is documented separately and
> authoritatively in [`docs/architecture/`](docs/architecture/):
> [00-assessment.md](docs/architecture/00-assessment.md) (why the redesign, what
> was wrong, what was decided) and
> [01-ingestion.md](docs/architecture/01-ingestion.md) (how a feed gets from a
> file picker into queryable tables). The sections below describe the original
> GO-Transit-only application, which still runs at `/map`.

## Overview

TransitFlow is a browser-based GO Transit network design simulator. Users can explore real GO Transit routes on a live map, design their own custom bus or train routes, run time-of-day simulations with real GTFS trip data, and share their network designs with a public community feed.

**Live site:** https://transit-flow-two.vercel.app

---

## What It Does

| Mode | Description |
|------|-------------|
| **Explore** | Browse all 44 GO Transit train and bus routes on a live interactive map powered by real GTFS data |
| **Design** | Draw custom bus or train routes — place stops, set frequency or fixed departure times, drop new stations |
| **Schedules** | Inspect departure times for every GO line or view/edit your own route's timetable |
| **Gap Finder** | Compare five [researched bus proposals](docs/research/gap-finder.md) and take every stop into the route builder |
| **Simulate** | Watch scheduled trips or switch on Live conditions for [modelled demand, capacity and delays](docs/research/simulation.md) |
| **Career** | Build bus and train lines at `/map?mode=career`, set frequencies and reinvest [daily profits](docs/research/game-economy.md). Earn a grade after ten years and keep playing |
| **Community** | Share your network designs publicly, load routes created by other users |
| **Service Updates** | Live GO Transit service alerts (delays, cancellations) scraped server-side |

---

## Tech Stack

| Layer | Technology |
|-------|-----------|
| **Framework** | Next.js 16 (App Router, React 19, TypeScript) |
| **Map** | Mapbox GL JS + `@mapbox/mapbox-gl-draw` |
| **Database** | Neon (serverless PostgreSQL) + Drizzle ORM |
| **Auth** | Auth.js (NextAuth) — GitHub + Google OAuth, custom sign-in page |
| **Styling** | Tailwind CSS v4 + shadcn/ui + Base UI + Framer Motion |
| **Hosting** | Vercel (Fluid Compute) |
| **Analytics** | Google Analytics 4 + live README stats via GitHub Actions |
| **CI** | GitHub Actions — lint + build + Playwright e2e on every push |

---

## System Design

```
Browser
  └── Next.js App Router (client/)
        ├── /map              — sandbox and career mode, picked by the `mode` parameter
        ├── /community        — public route feed (Neon DB, infinite scroll)
        ├── /service-updates  — server-scraped GO Transit alerts (5-min cache)
        ├── /auth/signin      — custom branded OAuth page
        └── /dashboard        — owner-only analytics dashboard

  API Routes (client/app/api/)
        ├── /simulation       — GTFS trip animation engine
        ├── /route-agent      — Claude AI route suggestions
        ├── /schedule-optimizer — Claude AI timetable optimization
        ├── /gotransit/*      — GTFS data endpoints (stops, variants, heatmap, coverage)
        ├── /community/posts  — CRUD for shared route designs
        ├── /bug-report       — creates GitHub issues via PAT (no account needed)
        └── /service-updates  — cached GO Transit alert JSON

  Data Layer
        ├── Neon PostgreSQL    — user accounts, community posts
        ├── Drizzle ORM        — type-safe schema + queries
        └── /public/gotransit/derived/
              ├── variant_stops.json      — pre-computed stop data per GO variant
              ├── variants_index.json     — route variant index
              ├── variant_lines.geojson   — line geometries
              └── simulation/            — trip animation artifacts (~900 trips)

  GitHub Actions
        ├── client-ci.yml            — lint + build + e2e on PRs/main
        └── update-readme-stats.yml  — hourly GA4 stats → readme.md commit
```

---

## Data Pipeline

There are now two, for different purposes.

**Dataset platform (current).** A user uploads a GTFS archive; it goes directly
to object storage over a resumable multipart upload, and a containerized worker
streams it into normalized Postgres tables. Nothing is committed to git and
nothing is precomputed by hand. See
[docs/architecture/01-ingestion.md](docs/architecture/01-ingestion.md).

**Legacy GO feed (still backing `/map`).** Raw GTFS lives under
`server/data/gotransit/`; derived assets are pre-computed into
`client/public/gotransit/derived/` via Python scripts:

```bash
python3 scripts/build_subroutes.py       # stop data per variant
python3 scripts/build_gtfs_derived.py    # route geometries
python3 scripts/build_simulation_artifacts.py  # trip animation data
```

Or from `client/`: `npm run gtfs:derive`

---

## Research, playback and career

- [Gap Finder](docs/research/gap-finder.md) ranks 32 corridors using `docs/research/corridors.json`. From the root, run `python3 scripts/build_network_gaps.py` to regenerate `client/public/gotransit/derived/network_gaps.json`. The five bus services supply the preview, the sandbox builder and the career office. Renew the source observations and the career stop matrix and road shapes together when endpoints change.
- [Operations](docs/research/simulation.md) is a pure seeded engine in `client/lib/operations.ts`. It schedules stop calls on whole seconds, groups waiting riders by destination and infers vehicle reuse. Sandbox playback writes positions to Mapbox directly. `usePlayback` publishes snapshots for the panels at about 4 Hz. Live conditions is opt-in. The shared Web Audio preference uses `transitflow.sound`.
- [Career](docs/research/game-economy.md) uses `client/lib/game/` for the cost book, service forecasts, scheduled trips, decisions, daily settlements and validation. `components/game/CareerMap.tsx` keeps one Mapbox GL canvas across all phases. Expand GO uses local weekday, Saturday and Sunday snapshots of GO trains and buses in `public/gotransit/derived/career_*.json`. Start from scratch excludes GO service and diversion. Rebuild this timetable and the population layer with `python3 scripts/build_career_region.py GO-GTFS.zip 2021_92-151_X.zip` using the [documented inputs](docs/research/game-economy.md#starting-network-and-transit-need). `lib/game/roads.json` contains full OSRM proposal paths and the Newmarket–Downsview Park section of GO variant BRB. Custom trains use direct track between stations. Custom buses save the Mapbox Directions path and leg durations in the career when available. Unrouted drafts link stops directly. Planning and reports work even without WebGL or a valid token. The default 360× day lasts 185 seconds plus decision pauses. Skip settles one day. Fast-forward iterates that engine and stops at bankruptcy, a ten-year grade or a player stop.
- Career planning accepts 2–25 map points or coordinates and 1–240 minutes between departures. The optional catalogues have 603 bus stops and 71 train stations. Run `python3 scripts/build_career_stops.py path/to/GO-GTFS.zip` before the regional build to update `client/lib/game/busStops.json`. The regional builder produces station data, three timetables, stop populations and a coarse population grid for [custom demand](docs/research/game-economy.md#custom-lines). Fares on completed rides pay for operations and train rentals. Buses, new stations and track use cash and carry forward. `lib/game/goLines.ts` handles edits to GO’s own lines, which are saved as a service with a `go` route code and settled against GO’s original. Rebuild its data with `python3 scripts/build_career_go_lines.py GO-GTFS.zip`. `lib/game/ttc.ts` handles optional TTC competition. Rebuild its data with `python3 scripts/build_career_ttc.py TTC-GTFS.zip`.
- A single version 2 career lives at `transitflow.career` in local storage. Loading validates the save and converts version 1 to a daily plan, keeping lines, owned stock and cumulative new rides. Only the last 60 daily reports are stored. Resuming operations replays the same seed up to the last answered decision. There are no career accounts, database migrations or writes to sandbox routes. Headless balance runs use `npm run balance` from `client/`. Add any new Node tests to the explicit `test:node` chain.

## Key Architectural Decisions

- **The GO feed's data is pre-computed at build time** — no heavy processing at request time. Simulation runs entirely client-side from pre-built JSON artifacts. Imported *datasets* work the other way: normalized in Postgres and queried per request.
- **The map loads a minified geometry layer.** `variant_lines.min.geojson` is 3.0 MB against the 59.3 MB full-precision file, same features, ≤6 m deviation. Regenerate with `npm run gtfs:minify`.
- **The sandbox and career mode share one page.** `components/map/MapPage.tsx` holds the header, tabs and unsaved-work prompt. It mounts `Sandbox` or `CareerGame` from the `mode` parameter, and `/play` redirects to career. Each mode has its own Mapbox map. `lib/mapView.ts` gives them the same base style and carries the view between them. `components/map/shell.css` sets the shared palette. Clean up map layers only while the canvas is connected, because the map may be removed first.
- **The sandbox** (`components/map/Sandbox.tsx`) coordinates Mapbox layers, draw mode, the route builder and GTFS overlays through hooks, custom events and `localStorage`. The simulation clock lives outside page state.
- **Community routes use optimistic UI** — deletes and posts update the feed immediately before the DB confirms.
- **Service alerts are scraped server-side** with a 5-minute cache — no client requests to gotransit.com.
- **Bug reporting requires no GitHub account** — form POSTs to `/api/bug-report` which creates a GitHub issue via a server-side PAT.
- **Auth guards** use dual-identity check (GitHub login OR Google email) for the owner dashboard.

---

## Vercel builds

Production tracks `main`. `feat/career-mode` keeps its integration preview. For a separate hosted preview, push a branch named `preview/<name>` that includes the Vercel configuration. GitHub Actions still checks app changes on ordinary feature PRs.

Vercel skips repository docs and README stats changes when the site matches the last successful deploy. Changes to the app, shared GTFS data or deployment configuration trigger a build. A first build, a same-commit redeploy or missing Git history also triggers a build. See [Vercel's build cost guide](https://vercel.com/docs/builds/reduce-build-costs).

---

## Environment Variables

```env
NEXT_PUBLIC_MAPBOX_ACCESS_TOKEN   — public Mapbox token (map rendering)
MAPBOX_ACCESS_TOKEN               — server-side Mapbox token (static images)
NEXT_PUBLIC_SITE_URL              — canonical URL
AUTH_SECRET                       — NextAuth session secret
AUTH_GITHUB_ID / AUTH_GITHUB_SECRET
AUTH_GOOGLE_ID / AUTH_GOOGLE_SECRET
DATABASE_URL                      — Neon PostgreSQL connection string
GITHUB_BUG_REPORT_TOKEN           — PAT for creating GitHub issues
S3_*                              — object storage for GTFS ingestion
OWNER_EMAILS — privileged-surface allowlist (Google sign-ins only)
```

See [`.env.example`](.env.example) for the full list and local setup.

---

## Project Structure

```
transit-flow/
├── client/                  — Next.js app (main product)
│   ├── app/                 — App Router pages + API routes
│   ├── components/          — React components
│   ├── lib/                 — shared utilities, DB, auth, GTFS helpers
│   ├── hooks/               — custom React hooks
│   └── public/gotransit/    — pre-computed GTFS data
├── worker/                  — containerized GTFS ingestion worker
├── docs/architecture/       — assessment + ingestion architecture
├── server/data/gotransit/   — raw GTFS feeds (legacy GO pipeline)
├── scripts/                 — Python + Node.js data pipeline scripts
└── .github/workflows/       — CI + README stats automation
```
