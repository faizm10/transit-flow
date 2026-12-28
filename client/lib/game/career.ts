import {
  createOperations,
  fleet,
  randomStream,
  type Incident,
} from "../operations";
import { commute } from "./commute";
import { costs } from "./costs";
import { anniversary, dayType, serviceDate } from "./calendar";
import {
  addedCost,
  departures,
  existingAssets,
  fleetNeeded,
  incremental,
  investment,
  retention,
  ridership,
  validFrequency,
  type Assets,
  type Service,
} from "./economy";
import { comparableMinutes, goLines, goService } from "./goLines";
import { palette, scheduled } from "./lines";
import { placed } from "./places";
import { sharedFrequency } from "./sharing";
import { ttcDepartures, ttcRivals } from "./ttc";

export type Difficulty = "Realistic" | "Relaxed";
export type StartingNetwork = "go" | "empty";
export type Phase = "plan" | "run" | "results" | "over" | "ending";
export interface Report {
  day: number;
  revenue: number;
  expenses: number;
  rental: number;
  capitalSpent: number;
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
}
export interface Career {
  version: 2;
  seed: number;
  difficulty: Difficulty;
  network: StartingNetwork;
  ttc: boolean;
  phase: Phase;
  day: number;
  capital: number;
  approval: number;
  lines: Service[];
  assets: Assets;
  history: Report[];
  lifetimeRides: number;
  period?: { days: number; profit: number; purchases: number; rides: number };
  railDays: number;
  trust: number;
  lastHeadways: Record<string, number>;
  fare: number;
  actions: boolean[];
  tutorial: boolean;
}
export function newCareer(
  difficulty: Difficulty,
  seed: number,
  network: StartingNetwork = "go",
  ttc = false,
): Career {
  return {
    version: 2,
    difficulty,
    network,
    ttc,
    seed,
    phase: "plan",
    day: 1,
    capital: 11750000 * (difficulty === "Relaxed" ? 1.5 : 1),
    approval: 60,
    lines: [],
    assets: existingAssets(),
    history: [],
    lifetimeRides: 0,
    railDays: 0,
    trust: 1,
    lastHeadways: {},
    fare: costs.fare.value,
    actions: [],
    tutorial: true,
  };
}
export const totalRiders = (g: Career) => g.lifetimeRides;
export const historyLimit = 60;
export const maxRunMinutes = 720;
export const startDay = 5.5 * 3600,
  endDay = 24 * 3600;

export function forecasts(game: Career) {
  return game.lines.map((line) => {
    const row = forecast(game, line);
    const service = addedCost(line);
    const fleet = fleetNeeded(line);
    if (!line.go)
      return {
        ...row,
        paid: row.gross,
        // Share of completed rides that pay the player.
        share: 1,
        net: incremental(row.gross, row.diversion),
        service,
        fleet,
      };
    // GO keeps the fares its own service would earn today.
    const extra = row.gross - forecast(game, goService(line.go)).gross;
    const share = extra / Math.max(1, row.gross);
    return { ...row, paid: extra, share, net: extra, service, fleet };
  });
}
function forecast(game: Career, line: Service) {
  const reliability = (game.history.at(-1)?.reliability ?? 95) / 100;
  const weekend = dayType(game.day) !== "weekday";
  const empty = game.network === "empty";
  const diversion = empty ? 0 : line.diversion;
  const baseline = empty
    ? { ...line, comparison: null, transfers: 0 }
    : line.go
      ? { ...line, minutes: comparableMinutes(line) }
      : line;
  // Commuter markets count people. Free placement uses a daily trip rate.
  const tripsPerPerson =
    line.go || line.vehicle === "rail" || line.stops.some(placed) ? 1 : 2;
  const alone = sharedFrequency(line, game.lines);
  const { rivals } = alone;
  let { frequency } = alone;
  let ttc = null;
  if (game.ttc) {
    frequency = sharedFrequency(
      line,
      game.lines,
      ttcDepartures(line, game.day),
    ).frequency;
    const share = 1 - frequency / alone.frequency;
    if (share >= 0.05) ttc = { share, routes: ttcRivals(line) };
  }
  const demand = Math.round(
    ridership(baseline, game.fare, reliability, game.trust, frequency) *
      tripsPerPerson *
      (weekend ? 0.75 : 1),
  );
  const spec = fleet[line.vehicle];
  const capacity = (spec.seats + spec.standing) * departures(line);
  const gross = Math.min(
    capacity,
    Math.round(demand * Math.min(1, 90 / line.headway)),
  );
  return {
    line,
    diversion,
    demand,
    rivals,
    ttc,
    gross,
  };
}
export function quote(g: Career) {
  const rows = forecasts(g);
  const capital = investment(g.lines, g.assets);
  const expenses = rows.reduce(
    (sum, r) => sum + r.service.total,
    capital.rental,
  );
  const net = rows.reduce((sum, r) => sum + r.net, 0);
  const gross = rows.reduce((sum, r) => sum + r.paid, 0);
  const revenue = Math.round(gross * g.fare);
  return {
    rows,
    capital,
    net,
    gross,
    revenue,
    expenses,
    balance: revenue - expenses,
  };
}
export function begin(g: Career): Career {
  if (
    !g.lines.length ||
    g.phase !== "plan" ||
    g.lines.some(
      (s) => !validFrequency(s.headway) || s.minutes > maxRunMinutes,
    ) ||
    quote(g).capital.total > g.capital
  )
    return g;
  return { ...g, phase: "run", actions: [] };
}

export function decisionsFor(g: Career) {
  const random = randomStream(g.seed + g.day * 104729);
  const winter = [0, 1, 11].includes(serviceDate(g.day).getUTCMonth());
  const events = [];
  if (!g.lines.length) return [];
  for (const morning of [true, false]) {
    if (g.day !== 1 && random() > (morning ? 0.18 : winter ? 0.15 : 0.06))
      continue;
    const target = Math.floor(random() * g.lines.length);
    const line = g.lines[target];
    const hour =
      g.day === 1
        ? morning
          ? 8
          : 17
        : (morning ? 7 : 15) + Math.floor(random() * 4);
    // Hold at a real outbound departure, including on infrequent routes.
    const time =
      6 * 3600 +
      Math.floor(((hour - 6) * 60) / line.headway) * line.headway * 60;
    const incident = morning
      ? {
          action: "Dispatch a spare",
          issue: "Breakdown" as const,
          price: costs.spare.value,
        }
      : winter
        ? {
            action: "Clear snow",
            issue: "Snow" as const,
            price: costs.response.value,
          }
        : {
            action: "Send a repair crew",
            issue:
              line.vehicle === "rail"
                ? ("Signal fault" as const)
                : ("Breakdown" as const),
            price: costs.response.value,
          };
    events.push({
      ...incident,
      time,
      target,
      duration: morning ? 3600 : 10800,
      delay: Math.round((7 + random() * 11) * 60),
    });
  }
  return events;
}
export const paidResponse = (g: Career) =>
  decisionsFor(g).reduce(
    (sum, event, i) => sum + (g.actions[i] ? event.price : 0),
    0,
  );

// Plans replace the service object on edits. Reuse immutable timetable data
// across simulated days, never passenger queues or operating state.
const schedules = new WeakMap<
  Service,
  { color: string; trips: ReturnType<typeof scheduled> }
>();
function timetable(line: Service, color: string) {
  const cached = schedules.get(line);
  if (cached?.color === color) return cached.trips;
  const trips = scheduled(line, color);
  schedules.set(line, { color, trips });
  return trips;
}
export function prepareDay(g: Career) {
  const random = randomStream(g.seed + g.day * 7919);
  const weather = 0.85 + random() * 0.3;
  const decisions = decisionsFor(g);
  const weekend = dayType(g.day) !== "weekday";
  const day = forecasts(g).map(({ line, demand, diversion, share }, i) => {
    const trips = timetable(line, palette[i % palette.length]);
    const events: Incident[] = [];
    decisions.forEach((d, j) => {
      if (d.target !== i) return;
      events.push({
        cause: d.issue,
        start: d.time,
        duration: d.duration,
        stop: trips[0].stops[0],
        route: line.name,
        delay: g.actions[j] ? 120 : d.delay,
        surge: 1,
      });
    });
    const engine = createOperations(trips, {
      live: true,
      weekend,
      seed: g.seed + g.day * 100 + i,
      incidents: events,
      demandByTerminus: commute(line.stops),
      peakSlowdown: weekend
        ? 0
        : (line.priority ? 0.025 : 0.06) *
          (0.9 + 0.2 * randomStream(g.seed + g.day * 131 + i)()),
      hourly: { [line.name]: (demand * weather) / 32 },
      vehicles: { [line.name]: line.vehicle },
    });
    return { line, engine, diversion, share };
  });
  return {
    day,
    decisions,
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
    riders = 0,
    wait = 0,
    peak = 0,
    denied = 0,
    onTime = 0,
    finished = 0;
  for (const { line, share, diversion, engine } of runs.day) {
    const r = engine.results();
    const paid = Math.round(r.completed * share);
    net += line.go ? paid : incremental(r.completed, diversion);
    gross += paid;
    riders += r.completed;
    wait += r.waitSeconds;
    peak = Math.max(peak, r.peak);
    denied += r.leftBehind;
    onTime += r.onTime;
    finished += r.finished;
  }
  const q = quote(g);
  const revenue = Math.round(gross * g.fare);
  const response = paidResponse(g);
  const balance = revenue - q.expenses - response;
  const capital = g.capital - q.capital.total + balance;
  const reliability = finished ? (100 * onTime) / finished : 0;
  // Riders compare today with yesterday, or with GO's own timetable.
  const before: Record<string, number> = { ...g.lastHeadways };
  for (const { go, id } of g.lines)
    if (go) before[id] ??= goService(go).headway;
  const restored = new Map(goLines.map((l) => ["go-" + l.route, l.headway]));
  const cut = Object.entries(before).some(
    ([id, h]) =>
      (g.lines.find((s) => s.id === id)?.headway ??
        restored.get(id) ??
        Infinity) > h,
  );
  const minutes = riders ? wait / riders / 60 : 0;
  const target = Math.max(
    0,
    reliability -
      Math.min(30, minutes / 2) -
      (peak >= 0.95 ? 10 : 0) -
      (denied ? 10 : 0),
  );
  const approval = Math.round(g.approval * 0.9 + target * 0.1);
  const report: Report = {
    day: g.day,
    revenue,
    expenses: q.expenses,
    rental: q.capital.rental,
    capitalSpent: q.capital.total,
    balance,
    net,
    gross,
    wait: minutes,
    peak,
    reliability,
    denied,
    approval,
    response,
    highlight:
      reliability >= 95
        ? "At least 95% of trips arrived within five minutes of schedule."
        : net.toLocaleString("en-CA") + " new rides today.",
    problem:
      balance < 0
        ? "Fares didn’t cover costs. Try fewer departures or a busier route."
        : denied
          ? "Riders missed full vehicles. Run more often or add capacity."
          : reliability < 95
            ? "Late arrivals hurt approval. Consider responding to incidents."
            : minutes > 20
              ? "Long waits cost riders. Try a shorter interval."
              : "Service is running well. Look for another busy area to connect.",
  };
  return {
    ...g,
    approval,
    phase: capital < 0 ? "over" : "results",
    assets: q.capital.assets,
    capital,
    lifetimeRides: Math.max(0, g.lifetimeRides + net),
    // Only new railways count, not trains GO already ran.
    railDays:
      g.railDays + Number(g.lines.some((l) => l.vehicle === "rail" && !l.go)),
    trust: retention(reliability / 100, peak, cut),
    lastHeadways: Object.fromEntries(g.lines.map((s) => [s.id, s.headway])),
    history: [...g.history, report].slice(-historyLimit),
  };
}
export function nextDay(g: Career): Career {
  if (g.phase !== "results" && g.phase !== "ending") return g;
  if (g.day === anniversary(10) - 1 && g.phase === "results")
    return { ...g, phase: "ending" };
  const next = { ...g };
  delete next.period;
  return {
    ...next,
    day: g.day + 1,
    phase: "plan",
    actions: [],
    tutorial: false,
  };
}
export function score(g: Career) {
  const mean =
    g.history.reduce((sum, r) => sum + r.expenses + r.response, 0) /
    Math.max(1, g.history.length);
  const reserves = mean
    ? Math.max(0, Math.min(24, g.capital / (mean * 30)))
    : 0;
  return (
    g.approval +
    g.lifetimeRides / 100000 +
    Math.min(80, g.railDays / 45) +
    reserves
  );
}
export function grade(g: Career) {
  const points = score(g);
  return points >= 200 ? "A" : points >= 170 ? "B" : points >= 110 ? "C" : "D";
}

// An explicit batch is a series of full day runs without paid interventions.
// Only publish complete results, including when stopped between days.
export function* simulateDays(start: Career, days: number) {
  let game = start;
  let profit = 0,
    purchases = 0,
    rides = 0;
  for (let i = 1; i <= days; i++) {
    const run = begin(game);
    if (run.phase !== "run") return;
    const result = finish(run);
    const r = result.history.at(-1)!;
    profit += r.balance;
    purchases += r.capitalSpent;
    rides += r.gross;
    yield { ...result, period: { days: i, profit, purchases, rides } };
    game = nextDay(result);
    if (game.phase !== "plan") return;
  }
}
