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
for (let i = 0; i < busStops.length; i++) {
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
