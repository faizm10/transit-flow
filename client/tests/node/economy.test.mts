import { anniversary, dayType, serviceDate } from "../../lib/game/calendar";
import { place, catchment, trainStations } from "../../lib/game/places";
import assert from "node:assert/strict";
import { costs, adjust } from "../../lib/game/costs";
import {
  validFrequency,
  departures,
  cycle,
  fleetNeeded,
  retention,
  ridership,
  investment,
  serviceCost,
  incremental,
  trainPrice,
} from "../../lib/game/economy";
import {
  newCareer,
  quote,
  finish,
  nextDay,
  begin,
  simulateDays,
  decisionsFor,
  grade,
  score,
  prepareDay,
} from "../../lib/game/career";
import {
  opportunities,
  customLine,
  rail,
  scheduled,
} from "../../lib/game/lines";

for (const item of Object.values(costs))
  assert.ok(
    item.unit &&
      item.year === 2026 &&
      item.source.startsWith("https://") &&
      item.confidence &&
      item.value > 0,
  );
assert.equal(Math.round(adjust(3424000, 2016)), 4507645);
assert.equal(costs.fare.value, 7.54);
assert.equal(costs.support.value, 14.93);
const game = newCareer("Realistic", 1);
game.lines = [opportunities[0]];
const s = game.lines[0],
  q = quote(game);
assert.equal(cycle(s), 130);
assert.deepEqual(fleetNeeded(s), { scheduled: 3, spares: 1, total: 4 });
assert.equal(q.capital.total, 4200000);
assert.equal(q.expenses, 8008);
assert.equal(q.rows[0].gross, 1172);
assert.equal(q.net, 879);
assert.equal(q.revenue, 8837);
assert.equal(q.balance, 829);
assert.equal(incremental(500, 1), 0);
assert.equal(investment([s], q.capital.assets).total, 0);
assert.equal(serviceCost({ ...s, tollKm: 10 }).access, 480);

assert.equal(scheduled(s, "#fff").length, 32);
assert.equal(customLine(s.stops)?.demand, s.demand);
assert.equal(customLine([]), null);
assert.equal(customLine([s.stops[0], s.stops[0]]), null);
const upgraded = { ...s, terminal: true, priority: true };
assert.ok(serviceCost(upgraded).total < q.expenses);
assert.equal(
  investment([upgraded], q.capital.assets).total,
  costs.terminal.value + costs.priority.value,
);
const rides = (changes: Partial<typeof s>, fare = 7.54, reliability = 1) =>
  ridership({ ...s, ...changes }, fare, reliability, 1);
for (const n of [
  rides({ demand: 10 }),
  rides({ minutes: 90 }),
  rides({ transfers: 0 }),
  rides({}, 10),
  rides({}, 7.54, 0.5),
])
  assert.ok(n < rides({}));
assert.ok(rides({ headway: 30 }) > rides({}));
assert.ok(
  rides({ headway: 15 }) - rides({ headway: 30 }) <
    rides({ headway: 30 }) - rides({}),
);
assert.ok(retention(1, 1, false) < retention(1, 0.7, false));
assert.ok(retention(1, 0.7, true) < 1);
const results = finish(begin(game));
assert.deepEqual(results, finish(begin(game)));
const firstReport = results.history[0];
const second = nextDay(results);
assert.equal(second.capital, results.capital);
assert.equal(second.day, 2);
assert.equal(second.history.length, 1);
assert.equal(second.tutorial, false);
assert.equal(quote(second).capital.total, 0);
assert.equal(firstReport.revenue, Math.round(firstReport.gross * game.fare));
assert.equal(firstReport.balance, firstReport.revenue - q.expenses);
assert.equal(
  results.capital,
  game.capital - q.capital.total + firstReport.balance,
);
assert.equal(results.lifetimeRides, firstReport.net);
const response = { ...begin(game), actions: [true, true] };
const day = prepareDay(response);
day.advance(28800);
assert.deepEqual(finish(response, day), finish(response));
assert.equal(finish(response).history[0].response, 6900);
assert.ok(
  finish(response).history[0].reliability > results.history[0].reliability,
);
assert.ok(newCareer("Relaxed", 1).capital > game.capital);
assert.equal(begin({ ...game, capital: 0 }).phase, "plan");

const losing = { ...game, lines: [{ ...s, demand: 1 }] };
const loss = finish(begin(losing));
assert.equal(loss.phase, "results");
assert.equal(
  loss.capital,
  game.capital - q.capital.total + loss.history[0].balance,
);
assert.equal(
  finish(begin({ ...losing, capital: q.capital.total })).phase,
  "over",
);
for (const headway of [0, -1, 1.5, 241, NaN]) {
  assert.ok(!validFrequency(headway));
  assert.equal(begin({ ...game, lines: [{ ...s, headway }] }).phase, "plan");
}
for (const headway of [1, 7, 17, 59, 61, 89, 120, 239, 240]) {
  const line = { ...s, headway };
  const trips = scheduled(line, "#111");
  assert.equal(departures(line), trips.length);
  assert.ok(trips.every((t) => t.departSec < 22 * 3600));
  assert.equal(trips[2].departSec - trips[0].departSec, headway * 60);
  for (const decision of decisionsFor({ ...game, lines: [line] }))
    assert.ok(trips.some((t) => t.departSec === decision.time));
}
const pins = [
  place(43.64, -79.38, "Waterfront"),
  place(43.67, -79.39, "Bloor"),
  place(43.702, -79.389, "Midtown"),
];
const train = { ...customLine(pins, undefined, true)!, headway: 17 };
assert.equal(train.vehicle, "rail");
assert.ok(catchment(pins, 2) > 0);
assert.equal(catchment([pins[0], pins[0]], 2), catchment([pins[0]], 2));
assert.ok(customLine([trainStations[0], pins[0]], undefined, true));
assert.ok(
  scheduled(train, "#336").every(
    (t) => t.route_type === 2 && t.stops.length === 3,
  ),
);
assert.equal(begin({ ...game, lines: [train] }).phase, "plan");
const company = { ...game, capital: 1e9, lines: [train] };
const build = quote(company).capital.building;
assert.equal(build.newStations, 3);
assert.equal(build.stationCost, 3 * costs.station.value);
assert.equal(build.trackCost, Math.round(build.km * costs.newTrack.value));
assert.equal(quote(company).capital.total, build.total);
// GO's own stations are already built, so only the track between them costs.
const goTrain = customLine(trainStations.slice(0, 2), undefined, true)!;
const goBuild = quote({ ...company, lines: [goTrain] }).capital.building;
assert.equal(goBuild.stationCost, 0);
assert.ok(goBuild.trackCost > 0);
// Lines share stations and track. Buses need neither.
const branch = customLine(pins.slice(0, 2), undefined, true)!;
assert.equal(
  quote({ ...company, lines: [train, branch] }).capital.building.total,
  build.total,
);
assert.equal(
  quote({ ...company, lines: [customLine(pins)!] }).capital.building.total,
  0,
);
assert.equal(
  quote(company).capital.rental,
  Math.round((trainPrice * fleetNeeded(train).total) / (30 * 365)),
);
const first = finish(begin(company));
assert.equal(first.railDays, 1);
assert.equal(first.assets.rail, 0);
assert.equal(
  first.capital,
  company.capital - build.total + first.history[0].balance,
);
assert.equal(quote(nextDay(first)).capital.total, 0);
assert.equal(
  quote(nextDay(first)).capital.rental,
  quote(company).capital.rental,
);
assert.deepEqual([1, 2, 3, 4, 5, 6].map(dayType), [
  "weekday",
  "weekday",
  "weekday",
  "saturday",
  "sunday",
  "weekday",
]);
assert.ok(quote({ ...game, day: 4 }).gross < q.gross);
assert.equal(
  serviceDate(anniversary(1)).toISOString().slice(0, 10),
  "2028-01-06",
);
assert.equal(
  serviceDate(anniversary(1) + 54)
    .toISOString()
    .slice(0, 10),
  "2028-02-29",
);
assert.equal(anniversary(10), 3654);
const end = nextDay({ ...results, day: anniversary(10) - 1 });
assert.equal(end.phase, "ending");
assert.equal(score({ ...end, railDays: 90 }), score(end) + 2);
assert.equal(grade({ ...end, approval: 100, lifetimeRides: 10000000 }), "A");
assert.equal(grade({ ...end, approval: 50 }), "D");
assert.equal(nextDay(end).day, 3654);
console.log(
  "Daily finance, schedules, custom stations, calendar and grade checks passed",
);

const week = Array.from(simulateDays(game, 7)).at(-1)!;
let manual = results;
for (let i = 1; i < 7; i++) manual = finish(begin(nextDay(manual)));
assert.deepEqual(nextDay(week), nextDay(manual));
assert.equal(week.period?.purchases, q.capital.total);
assert.equal(
  week.period?.profit,
  week.capital + q.capital.total - game.capital,
);
assert.equal(
  Array.from(simulateDays({ ...losing, capital: q.capital.total }, 7)).length,
  1,
);
assert.equal(
  Array.from(simulateDays({ ...game, day: anniversary(10) - 1 }, 7)).length,
  1,
);

// Nearby copies split one market instead of each collecting all of it.
function trainAt(shift: number, headway: number) {
  const stops = [
    place(43.6453, -79.3806 + shift, "South"),
    place(43.7, -79.4 + shift, "Middle"),
    place(43.7615, -79.4111 + shift, "North"),
  ];
  return { ...customLine(stops, undefined, true)!, headway };
}
const scratch = newCareer("Realistic", 1, "empty");
const plan = (...lines: ReturnType<typeof trainAt>[]) =>
  quote({ ...scratch, lines });
const half = plan(trainAt(0, 30));
const copies = plan(trainAt(0, 60), trainAt(0.0001, 60));
assert.ok(Math.abs(copies.gross / half.gross - 1) < 0.01);
assert.deepEqual(
  copies.rows.map((row) => row.rivals.length),
  [1, 1],
);
assert.ok(
  plan(trainAt(0, 30), trainAt(0.0001, 30), trainAt(0.0002, 30)).balance <
    half.balance,
);
const distant = trainAt(0.1, 30);
assert.equal(
  plan(trainAt(0, 30), distant).gross,
  half.gross + plan(distant).gross,
);
// A shared interchange alone does not make two lines compete.
const crossing = {
  ...customLine(
    [place(43.6453, -79.3806, "South"), place(43.64, -79.55, "West")],
    undefined,
    true,
  )!,
  headway: 30,
};
assert.equal(
  plan(trainAt(0, 30), crossing).gross,
  half.gross + plan(crossing).gross,
);
const suggested = quote({ ...game, lines: opportunities });
for (const row of suggested.rows) {
  assert.equal(row.gross, quote({ ...game, lines: [row.line] }).gross);
  assert.deepEqual(row.rivals, []);
}
console.log("Overlapping line checks passed");

// With the TTC on, riders choose between its routes and the player's line.
const withTtc = (...lines: ReturnType<typeof trainAt>[]) =>
  quote({ ...newCareer("Realistic", 1, "empty", true), lines }).rows[0];
const subway = withTtc(trainAt(0, 30));
assert.ok(subway.gross < half.rows[0].gross / 3);
assert.ok(subway.ttc!.share > 0.5 && subway.ttc!.routes.includes("Line 1"));
assert.equal(half.rows[0].ttc, null);
// Union to Mount Dennis has no direct route. Line 1 then Line 5 still counts.
const byStation = (code: string) => trainStations.find((s) => s.code === code)!;
const diagonal = withTtc({
  ...customLine([byStation("go-UN"), byStation("go-MD")], undefined, true)!,
  headway: 30,
});
assert.ok(diagonal.ttc!.share > 0.3);
assert.deepEqual(diagonal.ttc!.routes, ["Line 1", "Line 5"]);
// Hamilton is far beyond the TTC, so nothing changes there.
const hamilton = customLine([
  place(43.257, -79.87, "Downtown"),
  place(43.235, -79.77, "Stoney Creek"),
])!;
assert.equal(withTtc(hamilton).gross, plan(hamilton).gross);
assert.equal(withTtc(hamilton).ttc, null);
console.log("TTC competition checks passed");
