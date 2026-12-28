<div align="center">

<img src="client/public/landing-page.png" alt="TransitFlow — GO Transit explorer and route designer" width="100%" />

# TransitFlow

**Explore GO Transit, design routes and run a regional transit network in your browser.**

[![Live site](https://img.shields.io/badge/Live%20site-transit--flow--two.vercel.app-007A33?style=flat-square&logo=vercel&logoColor=white)](https://transit-flow-two.vercel.app)
[![CI](https://img.shields.io/github/actions/workflow/status/faizm10/transit-flow/client-ci.yml?branch=main&style=flat-square&label=CI)](https://github.com/faizm10/transit-flow/actions)
[![Next.js](https://img.shields.io/badge/Next.js-16-black?style=flat-square&logo=nextdotjs)](https://nextjs.org)
[![License](https://img.shields.io/badge/license-MIT-blue?style=flat-square)](LICENSE)

</div>

---

<!-- GA_STATS_START -->
## 📊 Live stats

| Metric | Last 7 days | Last 30 days | Last year |
|--------|:-----------:|:------------:|:---------:|
| Active users | **121** | **559** | **1,173** |
| Page views | **272** | **981** | **7,497** |
| Sessions | — | **582** | **1,536** |

<sub>🤖 Auto-updated every hour &nbsp;·&nbsp; Sun, 27 Dec 2026 02:59:04 GMT</sub>
<!-- GA_STATS_END -->

---

## What it does

| Mode | Description |
|------|-------------|
| **Explore** | Browse all 44 GO Transit train and bus routes on a live interactive map powered by real GTFS data |
| **Design** | Create a custom bus or train route — draw stops, set frequency or fixed departure times, and save |
| **Schedules** | Inspect departure times for every GO line, or view and edit your own route's timetable |
| **Gap Finder** | Compare five [researched bus proposals](docs/research/gap-finder.md) and take every stop into the route builder |
| **Simulate** | Watch scheduled trips or switch on Live conditions for [modelled demand, capacity and delays](docs/research/simulation.md) |
| **Career** | Run an expansion office at `/play` for ten years with [separate capital and operating budgets](docs/research/game-economy.md), then continue in endless play |
| **Community** | Share your network designs publicly and load routes created by other users |

---

## Two ways to play

- **Sandbox** at `/map` has no budget. Start with a Gap Finder proposal, design a route or load scheduled GO service. During playback, select a vehicle to follow it, inspect a disruption or change speed. Sound is optional and starts off.
- **Career** at `/play` starts with a first-year guide. Choose Realistic or Relaxed, check a forecast, run a weekday and review the annual report. Tap dollar amounts for assumptions and sources. Capital carries over. Three consecutive operating deficits close the office. Start from scratch or expand scheduled GO trains and buses. Compare estimated need, population and service on the [planning map](docs/research/game-economy.md#starting-network-and-transit-need). Under **Build**, name a bus service and connect 2 to 25 stops. **Budget** compares fare options and **Stats** tracks results. Search 603 weekday GO locations or tap the map. You can fund the line yourself or request a council grant for new buses once a year. The five researched routes and town requests are optional. The game saves one career in this browser. A new career replaces it after confirmation. Sandbox routes are separate.

TransitFlow is an independent simulation with no affiliation with GO Transit or Metrolinx. Passenger counts, proposed journey times and game finances are estimates. Timetables come from GTFS.

## Getting started

### Prerequisites

- Node.js 20+
- A [Mapbox](https://mapbox.com) public token for map tiles and road routing in both modes. Career planning, simulation and reports remain available if the map cannot load.

### Run locally

```bash
git clone https://github.com/faizm10/transit-flow.git
cd transit-flow/client
npm install
```

Create `client/.env.local`:

```env
NEXT_PUBLIC_MAPBOX_ACCESS_TOKEN=your_token_here
MAPBOX_ACCESS_TOKEN=your_token_here
```

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

---

## Check changes

From `client/`, run `npm run lint`, `npm run test:node`, `npm run build` and `npm run test:e2e` in order. Install the Chromium test browser once with `npx playwright install chromium`. Run `npm run balance` for 512 seeded career simulations. The [balance notes](docs/research/game-economy.md#balance-check) explain the four strategies and results.

Regenerate Gap Finder from the [frozen research inputs](docs/research/corridors.json) with `python3 scripts/build_network_gaps.py` from the repository root.

## Tech stack

- **Framework** — Next.js 16 (App Router, React 19)
- **Map** — Mapbox GL JS
- **Database** — Neon (PostgreSQL) + Drizzle ORM
- **Auth** — Auth.js (GitHub + Google OAuth)
- **Styling** — Astryx design system with Tailwind CSS v4 for layouts
- **Video** — Remotion

---

## GTFS data pipeline

Raw feeds live under `server/data/gotransit/`. Derived assets are written to `client/public/gotransit/derived/`.

```bash
# From repo root
python3 scripts/build_subroutes.py \
  --input_dir server/data/gotransit \
  --output_dir client/public/gotransit/derived

python3 scripts/build_gtfs_derived.py

# Simulation artifacts
python3 scripts/build_simulation_artifacts.py \
  --input_dir server/data/gotransit \
  --output_dir client/public/gotransit/derived/simulation \
  --source gotransit
```

Or from `client/`: `npm run gtfs:derive`

---

## Deployment

Hosted on [Vercel](https://vercel.com) with the project root set to `client/`. CI runs on every push via [GitHub Actions](.github/workflows/client-ci.yml).

Required environment variables on Vercel:

```
NEXT_PUBLIC_MAPBOX_ACCESS_TOKEN
MAPBOX_ACCESS_TOKEN
NEXT_PUBLIC_SITE_URL
AUTH_SECRET
AUTH_GITHUB_ID / AUTH_GITHUB_SECRET
AUTH_GOOGLE_ID / AUTH_GOOGLE_SECRET
DATABASE_URL
```

---

## Contributing

Issues and PRs are welcome. See the [open issues](https://github.com/faizm10/transit-flow/issues) for planned features.

---

<div align="center">

Independent project — not affiliated with Metrolinx or GO Transit.

</div>
