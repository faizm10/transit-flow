import assert from "node:assert/strict";
import { newCareer, begin, finish, nextYear } from "../../lib/game/career";
import { opportunities } from "../../lib/game/lines";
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
])
  assert.equal(readCareer(invalid), null);
