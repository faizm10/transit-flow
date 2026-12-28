# Changelog

Notable changes to TransitFlow. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

### Added

- **Career mode** with two starting balances, a first-day guide,
  local autosave, daily profit and cash, incident decisions, a ten-year
  grade and endless play. Skip finishes one day. Fast-forward simulates
  7, 30 or 365 days with a separate settlement for each.
- **Bus and train builders** support free map placement, coordinates,
  editable stop names, 603 existing bus locations and 71 rail stations.
  Set 1–240 minutes between departures. Buy buses and rent trainsets.
  New stations and track are paid for once. GO stations need no payment.
- **Include the TTC** is an optional, harder career setting. Toronto’s subways,
  streetcars and buses appear on the map, lower estimated need and compete for
  riders. Each line shows how many riders the TTC takes and on which routes.
- **Starting network** lets players build from scratch or expand the GO
  timetable. Plan up to 25 stops using population, service and estimated
  need layers. Compare fare projections and watch rush-hour slowdowns
  and directional commutes. Weekend demand and GO timetables change with the date.
- **Edit GO lines** in career mode. Under **Bus** or **Train**, choose **Edit GO
  line** to change the stops or frequency of any of GO’s 37 bus routes and seven
  train lines. GO keeps paying for its own service. You pay for what you add and
  earn fares from the extra riders.
- **Live conditions** for sandbox playback with seeded passengers, boarding
  limits, queues, delays and events. Inspect and follow a vehicle, jump to
  an incident, speed up the day or enable sound.
- A [cost book and balance report](docs/research/game-economy.md) and a
  reproducible `npm run balance` script for four career strategies.

- **VIA Rail feed.** Tick **VIA Rail** in **Explore → Feeds** (formerly Cities)
  to draw its national network on the map, with no upload or account needed.
- **Test this route.** Every saved route in **Browse → Mine** has a new route
  icon that opens a journey comparison. Pick an origin, destination, date and
  departure time to see the fastest journey on the existing GO network next to
  the same network with your route added: total journey time, waiting time,
  transfers, walking and the services used, plus a one-line verdict
  ("gets you there 12 min sooner", "only possible with your route",
  "doesn't improve this journey").
  - Timetable-aware: respects scheduled departures, the selected date's weekday
    service (including the previous night's after-midnight trips), a 3-minute
    minimum same-stop transfer and walk-plus-buffer transfers between nearby
    stops.
  - Custom routes run on their configured frequency bands, fixed departures or
    timetable, the same way they do in the simulation.
  - Estimated timings are marked with "≈" and an "Estimated" badge; when no
    journey is found, the result explains which search limit was hit.
  - Routing runs in a web worker, so the map and simulation stay responsive.
- **Show journey on map.** "Show on map" draws both compared journeys: the
  journey with your route in service colours (dotted walks) over a dashed grey
  existing-network journey, and fits the map to them. A floating bar has the
  legend plus "Back to results".
- **Pick places on the map.** The pin button in the From / To fields lets you
  click anywhere on the map; the point is named after the nearest stop.
- **Departure sweep.** Switch to "Time range" to compare every 10–60 minutes
  across up to 12 hours. Shows how many departures your route helps, the
  average and best time saved, a per-departure chart (click a column to open
  that journey) and a table view.
- **Network impact report.** A new "Check network impact" button (route list
  and journey test) compares every GO rail station and your route's stops with
  each other, with and without your route, at the same day and departure
  times. It reports how many journeys get faster, the average saving among
  them, how many need fewer transfers, which journeys become possible within
  the tested window, and the ten biggest improvements with the services used
  before and after. Limits and estimated timings are spelled out, and results
  describe travel options, not predicted passenger numbers.
- **More ways in.** Saving a route shows a "Test this route" toast action, and
  the simulation dock has a test button when a custom route is playing.

- **Five-year results.** A [blog post](client/app/blog/five-years/page.tsx) compares
  four career plans from 2027 to 2032, with and without the TTC. It has a cash chart and before and after screenshots of the TTC setting.
  Reproduce it with `npm run five-years`.

### Changed

- **One map page.** Explore, Design, Test and Career are now tabs on `/map` with
  the same header, side panel, colours and base map. The map keeps its position
  when you switch, Back moves between tabs, and Design asks before discarding
  unsaved work. `/play` redirects to the Career tab.
- **Hide the side panel** with the arrow on its edge to see the whole map in any
  tab. Drafts stay as you left them, and the panel returns when it is needed.

- **Career map** uses real Mapbox streets and GO rail shapes. Select stops
  on the map or in the list. Custom routes follow Mapbox Directions when available.
- **Gap Finder** shows [five bus proposals](docs/research/gap-finder.md)
  chosen from 32 candidates with the same scoring method. Each includes
  stops, sources, comparison times and estimates. The builder imports all stops.
- Playback updates vehicle positions directly and refreshes the panels
  about four times a second. Scheduled playback stays available without
  live conditions. The sandbox remains budget-free.

- **Simpler map page built around Explore → Design → Test → Share.**
  - The top bar is now the four steps. On phones they move to a bottom tab bar,
    and panels open as bottom sheets so the map stays visible.
  - New **Test** step: pick one of your routes and try a journey, check its
    network impact or simulate it, from one panel. Simulation lives here now.
  - **Share** is a step with a route picker and a link to community designs;
    the separate floating "saved routes" and "Share" buttons are gone.
  - **Schedules** moved out of the top bar into Explore ("View timetables")
    and Test ("More options").
  - Each saved route's test, impact, share and delete actions sit in one
    "⋯" menu instead of a row of icons.
  - "Report a bug" moved into the top bar instead of floating over the map
    controls.
  - Clear loading and error states: a "Loading map…" indicator, and a
    fallback message (instead of a crashed page) when the browser can't run
    the map. Panels still work without it.

- Custom-route schedule expansion is now shared between the simulation and the
  journey planner (`buildCustomRouteTrips` in `client/lib/simulation.ts`).

### Removed

- **Upgrades and tolls** on career bus lines. Older saves keep upgrades
  already bought. Unpaid upgrades and tolls are cleared.

### Fixed

- **Overlapping career lines** now share riders. Copies of a busy line each
  used to earn its full fares. The builder and line list name the lines that
  compete for the same trips.

### Known limitations

- Gap Finder baselines sample GO morning trips. Local connections may be
  faster. Passenger counts and operating events are modelled. Career uses
  selected bus stops and one rail expansion scenario. If directions fail,
  custom services connect stops directly.

- GO times come from one representative day per weekday in the feed week;
  holidays and date-specific service changes aren't modelled.
- Transfer times are flat defaults, not per station.
- Only the single best journey is shown.
- Journeys on the map join stops with straight lines rather than following
  track or road shapes.
