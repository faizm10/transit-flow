import { createOperations, randomStream, type Incident } from "../operations";
import { commute } from "./commute";
import { costs } from "./costs";
import {
  annual,
  days,
  existingAssets,
  fleetNeeded,
  incremental,
  investment,
  retention,
  ridership,
  serviceCost,
  type Assets,
  type Service,
} from "./economy";
import {
  isCustom,
  marketId,
  opportunities,
  palette,
  rail,
  scheduled,
} from "./lines";

export type Difficulty = "Realistic" | "Relaxed";
export type StartingNetwork = "go" | "empty";
export type Phase = "plan" | "run" | "results" | "over" | "ending";
export interface Report {
  year: number;
  revenue: number;
  expenses: number;
  capitalSpent: number;
  councilGrant?: number;
  balance: number;
  net: number;
  gross: number;
  wait: number;
  reliability: number;
  peak: number;
  denied: number;
  approval: number;
  highlight: string;
  problem: string;
  response: number;
  request: boolean;
}
export interface Career {
  version: 1;
  seed: number;
  difficulty: Difficulty;
  network: StartingNetwork;
  phase: Phase;
  year: number;
  capital: number;
  operating: number;
  approval: number;
  strikes: number;
  lines: Service[];
  assets: Assets;
  history: Report[];
  opening: number | null;
  trust: number;
  lastHeadways: Record<string, number>;
  fare: number;
  actions: boolean[];
  tutorial: boolean;
  council?: { id: string; name: string; grant: number; reason: string };
}
export function newCareer(
  difficulty: Difficulty,
  seed: number,
  network: StartingNetwork = "go",
): Career {
  const bonus = difficulty === "Relaxed" ? 1.5 : 1;
  return {
    version: 1,
    difficulty,
    network,
    seed,
    phase: "plan",
    year: 1,
    capital: 8200000 * bonus,
    operating: 3550000 * bonus,
    approval: 60,
    strikes: 0,
    lines: [],
    assets: existingAssets(),
    history: [],
    opening: null,
    trust: 1,
    lastHeadways: {},
    fare: costs.fare.value,
    actions: [],
    tutorial: true,
  };
}
export const totalRiders = (game: Career) =>
  game.history.reduce((sum, r) => sum + r.net, 0);
export function town(game: Career) {
  return opportunities[(game.year - 1) % opportunities.length];
}
export const paidResponse = (g: Career) =>
  (g.actions[0] ? costs.spare.value : 0) +
  (g.actions[1] ? costs.response.value : 0);
export function forecasts(game: Career) {
  const last = game.history.at(-1);
  const reliability = (last?.reliability ?? 95) / 100;
  return game.lines.map((line) => {
    const empty = game.network === "empty";
    const diversion = empty ? 0 : line.diversion;
    const baseline = empty ? { ...line, comparison: null, transfers: 0 } : line;
    const gross = ridership(baseline, game.fare, reliability, game.trust);
    const net = incremental(gross, diversion);
    return {
      line,
      diversion,
      gross,
      net,
      service: serviceCost(line),
      fleet: fleetNeeded(line),
    };
  });
}
// Council can pay for up to one coach, only against additional fleet purchases
// attributable to the submitted service. Removing the route removes the credit.
function launchCredit(g: Career, id: string, buses: number) {
  const without = investment(
    g.lines.filter((s) => s.id !== id),
    g.assets,
  );
  return Math.min(costs.coach.value, Math.max(0, buses - without.buses));
}
export function quote(g: Career) {
  const rows = forecasts(g);
  const capital = investment(g.lines, g.assets);
  const councilGrant = g.council?.grant
    ? Math.min(g.council.grant, launchCredit(g, g.council.id, capital.buses))
    : 0;
  capital.total -= councilGrant;
  const expenses = rows.reduce((sum, r) => sum + r.service.total, 0);
  const railGrant = Math.round(
    rows
      .filter((r) => r.line.vehicle === "rail")
      .reduce((sum, r) => sum + r.service.total, 0) * 0.8,
  );
  const net = annual(rows.reduce((sum, r) => sum + r.net, 0));
  const revenue = Math.round(net * g.fare);
  return {
    rows,
    capital,
    councilGrant,
    net,
    revenue,
    expenses,
    railGrant,
    balance: g.operating + railGrant + revenue - expenses,
  };
}
export function requestCouncil(g: Career, id: string): Career {
  if (g.phase !== "plan" || g.council || g.lastHeadways[id]) return g;
  const q = quote(g);
  const row = q.rows.find((r) => r.line.id === id);
  if (!row || !isCustom(row.line)) return g;
  const credit = launchCredit(g, id, q.capital.buses);
  let reason = "";
  if (!credit) reason = "No new buses are needed for this line.";
  else if (g.approval < 50)
    reason = "Reach 50% public approval before requesting support.";
  else if (annual(row.net) < 2 * row.service.hours)
    reason =
      "The forecast falls below two new rides per service hour. Try a busier pair of stops.";
  else if (q.balance < 0)
    reason =
      "The annual operating forecast is in deficit. Try fewer departures.";
  else if (q.capital.total - credit > g.capital)
    reason = "The fleet still exceeds available capital after the grant.";
  return {
    ...g,
    council: { id, name: row.line.name, grant: reason ? 0 : credit, reason },
  };
}

export const railShare = Math.round(
  investment([rail], existingAssets()).rail * 0.2,
);
export function canBuildRail(g: Career) {
  return (
    g.phase === "plan" &&
    g.year >= 4 &&
    totalRiders(g) >= 350000 &&
    g.approval >= 68 &&
    g.capital - quote(g).capital.total >= railShare &&
    g.opening === null
  );
}
export function buildRail(g: Career) {
  if (!canBuildRail(g)) return g;
  return {
    ...g,
    opening: g.year + 3,
    capital: g.capital - railShare,
    assets: { ...g.assets, rail: fleetNeeded(rail).total },
  };
}
export function begin(g: Career): Career {
  if (
    !g.lines.length ||
    g.phase !== "plan" ||
    g.lines.some(
      (s) =>
        s.vehicle === "rail" &&
        (s.id !== rail.id || !g.opening || g.opening > g.year),
    )
  )
    return g;
  const q = quote(g);
  if (q.capital.total > g.capital) return g;
  return { ...g, phase: "run", actions: [] };
}
export const decisions = [
  {
    time: 8 * 3600,
    action: "Dispatch a spare",
    issue: "Breakdown",
    price: costs.spare.value,
  },
  {
    time: 17 * 3600,
    action: "Clear snow",
    issue: "Snow",
    price: costs.response.value,
  },
] as const;
export const startDay = 5.5 * 3600,
  endDay = 24 * 3600;
export function prepareDay(g: Career) {
  const random = randomStream(g.seed + g.year * 7919);
  const weather = 0.85 + random() * 0.3;
  const target = decisions.map(() => Math.floor(random() * g.lines.length));
  const day = forecasts(g).map(({ line, gross, diversion }, i) => {
    const trips = scheduled(line, palette[i % palette.length]);
    const events: Incident[] = [];
    for (let j = 0; j < decisions.length; j++) {
      if (target[j] !== i) continue;
      const d = decisions[j];
      events.push({
        cause: d.issue,
        start: d.time,
        duration: j ? 10800 : 3600,
        stop: trips[0].stops[0],
        route: line.name,
        delay: Math.round((7 + random() * 11) * 60),
        surge: 1,
      });
    }
    for (const event of events)
      if (g.actions[event.cause === "Snow" ? 1 : 0]) event.delay = 120;
    const engine = createOperations(trips, {
      live: true,
      seed: g.seed + g.year * 100 + i,
      incidents: events,
      demandByTerminus: commute(line.stops),
      peakSlowdown:
        (line.priority ? 0.025 : 0.06) *
        (0.9 + 0.2 * randomStream(g.seed + g.year * 131 + i)()),
      hourly: { [line.name]: (gross * weather) / 32 },
      vehicles: { [line.name]: line.vehicle },
    });
    return { line, engine, diversion };
  });
  return {
    day,
    target,
    advance: (at: number) => {
      for (const item of day) item.engine.advance(at);
    },
  };
}
export function finish(g: Career, runs = prepareDay(g)): Career {
  if (g.phase !== "run") return g;
  const lastRun = Math.max(...g.lines.map((line) => line.minutes)) * 60;
  runs.advance(Math.max(endDay + 7200, 22 * 3600 + lastRun * 1.1 + 7200));
  let net = 0,
    gross = 0,
    wait = 0,
    peak = 0,
    denied = 0,
    onTime = 0,
    finished = 0;
  for (const { diversion, engine } of runs.day) {
    const r = engine.results();
    net += incremental(r.completed, diversion);
    gross += r.completed;
    wait += r.waitSeconds;
    peak = Math.max(peak, r.peak);
    denied += r.leftBehind;
    onTime += r.onTime;
    finished += r.finished;
  }
  const q = quote(g);
  const revenue = Math.round(annual(net) * g.fare);
  const response = paidResponse(g);
  const balance = g.operating + q.railGrant + revenue - q.expenses - response;
  const strikes = balance < 0 ? g.strikes + 1 : 0;
  const reliability = finished ? (100 * onTime) / finished : 0;
  const requested = marketId(town(g).stops);
  const request = g.lines.some((s) => marketId(s.stops) === requested);
  const change =
    (balance < 0 ? -16 : 3) +
    (reliability >= 95 ? 4 : -3) +
    (request ? 4 : 0) -
    (peak >= 0.95 ? 6 : 0) -
    (denied ? 3 : 0);
  const approval = Math.max(0, Math.min(100, g.approval + change));
  const cut = Object.entries(g.lastHeadways).some(
    ([id, h]) => (g.lines.find((s) => s.id === id)?.headway ?? Infinity) > h,
  );
  const report: Report = {
    year: g.year,
    revenue,
    expenses: q.expenses,
    councilGrant: q.councilGrant,
    capitalSpent: q.capital.total + (g.opening === g.year + 3 ? railShare : 0),
    balance,
    net: annual(net),
    gross: annual(gross),
    wait: gross ? wait / gross / 60 : 0,
    peak,
    reliability,
    denied,
    approval,
    response,
    request,
    highlight: request
      ? "The town request earned four approval points."
      : reliability >= 95
        ? "At least 95% of trips arrived within five minutes."
        : annual(net).toLocaleString("en-CA") + " new rides this year.",
    problem:
      balance < 0
        ? "Operating costs exceeded funding and fares. Lengthen a headway."
        : peak >= 0.95
          ? "Crowding hurt approval. Try a larger bus."
          : reliability < 95
            ? "Late arrivals hurt approval. Fund incident response."
            : "Average waits are " +
              (gross ? Math.round(wait / gross / 60) : 0) +
              " minutes. Test a shorter headway.",
  };
  return {
    ...g,
    approval,
    strikes,
    phase: strikes >= 3 ? "over" : "results",
    assets: q.capital.assets,
    capital: g.capital - q.capital.total,
    trust: retention(reliability / 100, peak, cut),
    lastHeadways: Object.fromEntries(g.lines.map((s) => [s.id, s.headway])),
    history: [...g.history, report],
  };
}
export function nextYear(g: Career): Career {
  if (g.phase !== "results" && g.phase !== "ending") return g;
  if (g.year === 10 && g.phase === "results") return { ...g, phase: "ending" };
  const r = g.history.at(-1)!;
  const multiplier = g.difficulty === "Relaxed" ? 1.5 : 1;
  const operating = Math.round(
    (3200000 + Math.min(12, g.year) * 440000 + r.net * 10 + g.approval * 6000) *
      multiplier,
  );
  const capital =
    g.capital +
    Math.round((3500000 + g.approval * 52000 + r.net * 7) * multiplier);
  let lines = g.lines.slice();
  if (g.strikes >= 2) {
    const buses = lines
      .filter((s) => s.vehicle !== "rail")
      .sort((a, b) => serviceCost(b).total - serviceCost(a).total);
    if (buses.length > 1) lines = lines.filter((s) => s.id !== buses[0].id);
    lines = lines.map((s) => ({ ...s, headway: 60 }));
  }
  if (g.opening === g.year + 1) lines.push(rail);
  const next = { ...g };
  delete next.council;
  return {
    ...next,
    year: g.year + 1,
    phase: "plan",
    operating,
    capital,
    lines,
    actions: [],
    tutorial: false,
  };
}
export function score(g: Career) {
  const railYears = g.opening ? Math.max(0, g.year - g.opening + 1) : 0;
  return g.approval + totalRiders(g) / 100000 + railYears * 22 - 15 * g.strikes;
}
export function grade(g: Career) {
  const points = score(g);
  return points >= 200 ? "A" : points >= 170 ? "B" : points >= 110 ? "C" : "D";
}
