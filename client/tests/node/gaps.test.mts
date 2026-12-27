import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gapPath, type NetworkGapsFile } from "../../lib/networkGaps";

const data: NetworkGapsFile = JSON.parse(readFileSync("public/gotransit/derived/network_gaps.json", "utf8"));
assert.equal(data.count, 5);
assert.equal(data.gaps.length, 5);
assert.equal(new Set(data.gaps.map(g => g.id)).size, 5);
for (const g of data.gaps) {
  assert.equal(g.mode, "bus");
  assert.ok(g.note && g.serves && g.confidence && g.headway > 0);
  assert.ok(g.stops.length >= 3 && g.stops.length <= 6);
  assert.ok(g.stops.every(stop => stop.name && stop.code && stop.lat > 0 && stop.lon < 0));
  assert.deepEqual(gapPath(g), g.stops.map(s => [s.lon, s.lat]));
  assert.ok(g.current.transfers && g.current.minutes > g.proposedMin);
  assert.ok(g.annualCost[0] > 0 && g.annualCost[1] > g.annualCost[0]);
  assert.ok(Object.keys(g.sources).length >= 5);
}
