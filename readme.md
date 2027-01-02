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
| Active users | **1,915** | **2,417** | **3,084** |
| Page views | **2,408** | **3,171** | **9,898** |
| Sessions | — | **2,434** | **3,457** |

<sub>🤖 Auto-updated every hour &nbsp;·&nbsp; Sat, 02 Jan 2027 07:17:15 GMT</sub>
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
| **Career** | Build bus and train lines in the **Career** tab, set frequencies and reinvest [daily profits](docs/research/game-economy.md). Earn a grade after ten years and keep playing |
| **Community** | Share your network designs publicly and load routes created by other users |

---

## Two ways to play

Both live on the map page at `/map`. Switch between them with the tabs at the top, or at the bottom on a phone.

- **Sandbox** (Explore, Design and Test) has no budget. Start with a Gap Finder proposal, design a route or load scheduled GO service. During playback, select a vehicle to follow it, inspect a disruption or change speed. Sound is optional and starts off.
- **Career** lets you start from scratch or expand scheduled GO trains and buses. Compare estimated need, population and service on the [planning map](docs/research/game-economy.md#starting-network-and-transit-need). Select **Bus** or **Train** and click the map in order. You can also enter coordinates or use 603 GO bus locations and 71 rail stations. Name your line and set 1–240 whole minutes between departures. The five researched routes remain optional. Choose **Edit GO line** to change the stops or frequency of a line GO already runs, paying only for what you add. Tick **Include the TTC** for a harder career where Toronto’s subways, streetcars and buses compete for riders.
- **Budget** compares fares with running costs and train rentals. Buses, new train stations and track are one-time purchases. Profit grows your cash reserve and losses draw it down. **Run day** plays a dated service day. **Skip day** settles just that day. **Fast-forward** runs 7, 30 or 365 days with the same plan. **Stats** keeps the latest 60 daily results. Your browser retains one career separate from the sandbox. Starting over requires confirmation.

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

From `client/`, run `npm run lint`, `npm run test:node`, `npm run build` and `npm run test:e2e` in order. Install the Chromium test browser once with `npx playwright install chromium`. Run `npm run balance` for 32 seeded daily career simulations or `npm run balance -- 8` to reproduce the 64-run check. The [balance notes](docs/research/game-economy.md#balance-check) explain the four strategies and results.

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
