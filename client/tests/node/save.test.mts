import { readFileSync } from "node:fs";
import { commute } from "../../lib/game/commute";
import { needZones, displayZones } from "../../lib/game/need";
import { scheduledFleet, type Weekday } from "../../lib/game/weekday";
import { place, trainStations } from "../../lib/game/places";
import { quote } from "../../lib/game/career";
import assert from "node:assert/strict";
import { newCareer, begin, finish, nextDay } from "../../lib/game/career";
import {
  opportunities,
  busStops,
  customLine,
  rail,
  geometry,
  scheduled,
} from "../../lib/game/lines";
import { readCareer } from "../../lib/game/save";
const start = newCareer("Relaxed", 52);
start.lines = [opportunities[2]];
const run = begin(start),
  report = finish(run);
for (const g of [start, run, report, nextDay(report)])
  assert.deepEqual(readCareer(JSON.stringify(g)), g);
for (const invalid of [
  null,
  "",
  "oops",
  "{}",
  JSON.stringify({ ...run, version: 0 }),
  JSON.stringify({ ...run, lines: [] }),
  JSON.stringify({ ...run, lines: [{ ...run.lines[0], headway: 0 }] }),
  JSON.stringify({ ...report, history: [] }),
  JSON.stringify({ ...report, phase: "ending" }),
  JSON.stringify({ ...report, phase: "over" }),
  JSON.stringify({
    ...run,
    lines: [{ ...rail, stops: [...rail.stops].reverse() }],
  }),
  JSON.stringify({
    ...run,
    lines: [
      {
        ...run.lines[0],
        path: [
          [12, 91],
          [5, 21],
        ],
      },
    ],
  }),
  JSON.stringify({ ...run, lines: [run.lines[0], run.lines[0]] }),
])
  assert.equal(readCareer(invalid), null);

// A large draft can be saved before the player has balanced its budget.
const lines = [];
for (let i = 0; i < 15; i++) {
  for (let j = 0; j < i; j++) {
    const line = customLine([busStops[i], busStops[j]]);
    if (line) lines.push(line);
  }
}
assert.ok(lines.length > 20);
const draft = { ...start, lines };
assert.deepEqual(readCareer(JSON.stringify(draft)), draft);

// Road paths survive a reload and drive both directions of the timetable.
const custom = customLine(opportunities[0].stops)!;
const upgraded = { ...custom, terminal: true, priority: true, tollKm: 12 };
const reopened = readCareer(
  JSON.stringify({
    ...start,
    lines: [upgraded],
    assets: { ...start.assets, priority: [custom.id] },
  }),
)!;
assert.deepEqual(reopened.lines, [{ ...custom, priority: true }]);
const path = geometry(opportunities[0]);
const restored = readCareer(
  JSON.stringify({ ...start, lines: [{ ...custom, path }] }),
)!;
assert.deepEqual(geometry(restored.lines[0]), path);
const trips = scheduled(restored.lines[0], "#000");
assert.deepEqual(trips[0].shape, path);
assert.deepEqual(trips[1].shape, [...path].reverse());
for (const line of [...opportunities, rail]) {
  const coords = geometry(line);
  assert.ok(coords.length > line.stops.length);
  const first = coords[0],
    last = coords.at(-1)!;
  assert.ok(
    Math.abs(first[0] - line.stops[0].lon) < 0.002 &&
      Math.abs(first[1] - line.stops[0].lat) < 0.002,
  );
  assert.ok(
    Math.abs(last[0] - line.stops.at(-1)!.lon) < 0.002 &&
      Math.abs(last[1] - line.stops.at(-1)!.lat) < 0.002,
  );
}

// Custom routes are saved independently of the five suggestions.
assert.equal(busStops.length, 603);
assert.equal(new Set(busStops.map((s) => s.code)).size, busStops.length);
const stop = (code: string) => busStops.find((s) => s.code === code)!;
const airport = {
  ...customLine([stop("00132"), stop("PA")])!,
  name: "Airport shuttle",
};
assert.ok(airport.demand > 0);
assert.equal(airport.diversion, 0.75);
assert.equal(customLine(busStops.slice(0, 26)), null);
assert.equal(
  customLine([stop("PA"), { ...stop("00132"), code: "bogus" }]),
  null,
);
const plan = { ...newCareer("Realistic", 17), lines: [airport] };

const customPins = [
  place(43.638, -79.397, "Quay"),
  place(43.673, -79.4, "Annex"),
];
const train = { ...customLine(customPins, undefined, true)!, headway: 31 };
const bus = { ...customLine(customPins)!, headway: 23 };
assert.equal(trainStations.length, 71);
const both = { ...plan, capital: 1e9, lines: [train, bus] };
const results = finish(begin(both));
for (const game of [both, begin(both), results, nextDay(results)])
  assert.deepEqual(readCareer(JSON.stringify(game)), game);
assert.equal(
  readCareer(
    JSON.stringify({
      ...both,
      lines: [
        { ...train, stops: [{ ...customPins[0], lat: 43 }, customPins[1]] },
      ],
    }),
  ),
  null,
);
assert.equal(
  readCareer(
    JSON.stringify({ ...both, lines: [train, { ...bus, headway: 14.7 }] }),
  ),
  null,
);
// Trains that ran before construction costs are not billed for it.
const withoutTrack = (assets: typeof both.assets) => ({
  ...assets,
  stations: undefined,
  track: undefined,
});
const running = {
  ...nextDay(results),
  assets: withoutTrack(results.assets),
};
assert.equal(quote(readCareer(JSON.stringify(running))!).capital.total, 0);
const planned = { ...both, assets: withoutTrack(both.assets) };
assert.ok(
  quote(readCareer(JSON.stringify(planned))!).capital.building.total > 0,
);
const old = {
  ...plan,
  version: 1,
  year: 2,
  history: [{ year: 1, net: 555, balance: 7 }],
  operating: 12345,
  opening: null,
};
const migrated = readCareer(JSON.stringify(old))!;
assert.equal(migrated.day, 366);
assert.equal(migrated.capital, plan.capital + old.operating);
assert.equal(migrated.lifetimeRides, 555);
assert.equal(migrated.history.length, 0);
assert.deepEqual(migrated.lines, plan.lines);
assert.deepEqual(readCareer(JSON.stringify(migrated)), migrated);
assert.equal(readCareer(JSON.stringify({ ...old, year: 3 })), null);
// Careers saved before the TTC option keep playing without it.
assert.equal(
  readCareer(JSON.stringify({ ...plan, ttc: undefined }))?.ttc,
  false,
);
const local = { ...plan, ttc: true };
assert.deepEqual(readCareer(JSON.stringify(local)), local);
const ground = { ...newCareer("Realistic", 17, "empty"), lines: [airport] };
assert.equal(quote(ground).rows[0].diversion, 0);
assert.equal(quote(ground).rows[0].gross, quote(ground).rows[0].net);
assert.equal(quote(plan).rows[0].diversion, 0.75);
assert.equal(
  readCareer(JSON.stringify({ ...plan, network: undefined }))?.network,
  "go",
);
assert.equal(readCareer(JSON.stringify({ ...plan, network: "invalid" })), null);
assert.equal(nextDay(finish(begin(ground))).network, "empty");
const totalNeed = (ttc: boolean) =>
  needZones("empty", [], ttc).reduce((n, z) => n + z.score, 0);
assert.ok(totalNeed(true) < totalNeed(false));
const empty = needZones("empty", []),
  existing = needZones("go", []);
assert.equal(
  empty.reduce((n, z) => n + z.population, 0),
  3571313,
);
assert.ok(existing[0].score < empty[0].score);
assert.equal(displayZones(empty, "Service").length, 0);
assert.ok(displayZones(existing, "Service").length > 0);
assert.equal(displayZones(existing, "Off").length, 0);
const hub = empty[0].stop;
const served = needZones("empty", [customLine([hub, stop("PA")])!]).find(
  (z) => z.stop === hub,
)!;
assert.equal(served.score, empty[0].score / 2);
assert.equal(served.calls, 32);
const long = customLine(busStops.slice(0, 25), Array(24).fill(120))!;
assert.equal(long.stops.length, 25);
assert.deepEqual(
  readCareer(JSON.stringify({ ...ground, lines: [long] }))?.lines,
  [long],
);
assert.equal(
  readCareer(
    JSON.stringify({ ...ground, lines: [{ ...long, legSeconds: [1] }] }),
  ),
  null,
);
const multi = customLine(
  [stop("00132"), stop("02654"), stop("PA")],
  [180, 780],
)!;
const schedule = scheduled(multi, "#fff");
for (const trip of schedule) {
  const times = trip.stops.map((s) => s.t);
  assert.equal(times[0], trip.departSec);
  assert.equal(times[2], trip.arriveSec);
  assert.ok(times[0] < times[1] && times[1] < times[2]);
  assert.equal(
    times[1] - times[0] < times[2] - times[1],
    trip.stops[0].stop_id === "00132",
  );
}
const flows = commute(multi.stops);
for (let period = 0; period < 3; period++) {
  const total = Object.values(flows)
    .flat()
    .reduce((n, f) => n + f[period].share, 0);
  assert.ok(Math.abs(total - 2) < 1e-8);
}
assert.notEqual(flows["00132"][0][0].share, flows["00132"][0][2].share);
const data = JSON.parse(
  readFileSync("public/gotransit/derived/career_weekday.json", "utf8"),
) as Weekday;
assert.equal(data.trips.length, 1794);
for (const [key, calls] of data.trips) {
  const line = data.lines[key];
  assert.equal(calls[0][2], 0);
  assert.equal(calls.at(-1)![2], line.path.length - 1);
  for (let i = 1; i < calls.length; i++) {
    assert.ok(calls[i][0] >= calls[i - 1][1] && calls[i][2] > calls[i - 1][2]);
  }
}
const peak = scheduledFleet(data)(8 * 3600);
assert.ok(
  peak.some((v) => v.routeType === 2) && peak.some((v) => v.routeType === 3),
);
assert.ok(
  peak.every((v) => v.pos.every(Number.isFinite) && Number.isFinite(v.bearing)),
);

for (const [kind, trips] of [
  ["saturday", 1249],
  ["sunday", 1226],
] as const) {
  const weekend = JSON.parse(
    readFileSync("public/gotransit/derived/career_" + kind + ".json", "utf8"),
  ) as Weekday;
  assert.equal(weekend.trips.length, trips);
  const fleet = scheduledFleet(weekend)(12 * 3600);
  assert.ok(
    fleet.some((v) => v.routeType === 2) &&
      fleet.some((v) => v.routeType === 3),
  );
  assert.ok(fleet.every((v) => v.pos.every(Number.isFinite)));
}
