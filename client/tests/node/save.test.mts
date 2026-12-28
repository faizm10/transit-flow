import { costs } from "../../lib/game/costs";
import { quote, requestCouncil } from "../../lib/game/career";
import assert from "node:assert/strict";
import { newCareer, begin, finish, nextYear } from "../../lib/game/career";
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
for (const g of [start, run, report, nextYear(report)])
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
  JSON.stringify({ ...run, lines: [rail] }),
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

// Custom routes and grants are saved independently of the five suggestions.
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
const funded = requestCouncil(plan, airport.id);
const credit = costs.coach.value;
assert.equal(funded.council?.grant, credit);
assert.equal(quote(funded).capital.total, quote(plan).capital.total - credit);
assert.equal(quote(funded).balance, quote(plan).balance);
assert.equal(quote({ ...funded, lines: [opportunities[0]] }).councilGrant, 0);
assert.equal(
  quote({ ...funded, assets: { ...funded.assets, coach: 15 } }).councilGrant,
  0,
);
assert.equal(requestCouncil(start, start.lines[0].id), start);
const results = finish(begin(funded));
assert.equal(results.history[0].councilGrant, credit);
assert.equal(results.capital, plan.capital - quote(funded).capital.total);
assert.equal(nextYear(results).council, undefined);
const yearTwo = nextYear(results);
assert.equal(requestCouncil(yearTwo, airport.id), yearTwo);
for (const game of [funded, begin(funded), results, yearTwo])
  assert.deepEqual(readCareer(JSON.stringify(game)), game);
for (const edits of [
  { approval: 49 },
  { operating: 0 },
  { capital: 0 },
  { assets: { ...plan.assets, coach: 15 } },
  { lines: [{ ...airport, demand: 1 }] },
]) {
  const rejected = requestCouncil({ ...plan, ...edits }, airport.id);
  assert.ok(rejected.council?.reason);
  assert.equal(rejected.council.grant, 0);
  const retry = { ...rejected, approval: 100, lines: [airport, custom] };
  assert.equal(requestCouncil(retry, custom.id), retry);
  assert.equal(
    quote(rejected).capital.total,
    quote({ ...plan, ...edits }).capital.total,
  );
}
assert.equal(
  begin(requestCouncil({ ...plan, approval: 49 }, airport.id)).phase,
  "run",
);
