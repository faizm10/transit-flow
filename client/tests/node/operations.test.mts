import assert from "node:assert/strict";
import { createOperations, type Incident } from "../../lib/operations";
import {
  buildShapeCache,
  getTripPosition,
  type SimTrip,
} from "../../lib/simulation";

function trip(id: string, t: number, reverse = false): SimTrip {
  const names = reverse ? ["B", "X", "A"] : ["A", "X", "B"];
  const stops = names.map((stop_name, i) => ({
    stop_name,
    t: t + i * 300,
    shapeFrac: i / 2,
    lon: reverse ? 2 - i : i,
    lat: 43,
  }));
  return {
    trip_id: id,
    departSec: t,
    arriveSec: t + 600,
    route_type: 3,
    route_short_name: "B",
    route_long_name: "Bus",
    start_stop_name: names[0],
    end_stop_name: names[2],
    shape: stops.map((s) => [s.lon, s.lat]),
    stops,
    color: "#000",
    source: "custom",
    start_time: "",
    end_time: "",
  };
}
const first = trip("1", 25200);
const second = trip("2", 26100, true);
const trips = [first, second, trip("3", 27000)];
const incident: Incident = {
  cause: "Snow",
  start: 25200,
  duration: 300,
  delay: 480,
  route: "B",
  stop: first.stops[0],
  surge: 1,
};
const options = {
  seed: 4,
  live: true,
  incidents: [incident],
  hourly: { B: 1300 },
};
function simulate(delta: number) {
  const sim = createOperations(trips, options);
  for (let at = 24500; at < 28000; at += delta) {
    sim.advance(at);
    for (const v of sim.vehicles()) assert.ok(v.load <= 55);
    const r = sim.results();
    assert.equal(r.arrived, r.waiting + r.riding + r.completed + r.gaveUp);
  }
  sim.advance(36000);
  return sim.results();
}
const result = simulate(1.1);
assert.deepEqual(result, simulate(277.25));
assert.equal(result.peak, 1);
assert.ok(result.gaveUp > 0 && result.leftBehind > 0 && result.carried > 0);
assert.equal(result.carried, result.completed);
assert.equal(result.waiting, 0);
const delayed = createOperations(trips, { ...options, hourly: { B: 0 } });
delayed.advance(26100);
assert.equal(delayed.vehicles()[0].tripId, "1");
delayed.advance(26580);
assert.equal(delayed.vehicles()[0].tripId, "2");
assert.equal(delayed.vehicles()[0].delay, 480);
const clean = createOperations(trips, { ...options, live: false });
const cache = buildShapeCache(first.shape);
for (const stop of first.stops) {
  clean.advance(stop.t);
  assert.deepEqual(getTripPosition(first, cache, stop.t)?.pos, [
    stop.lon,
    stop.lat,
  ]);
}
assert.deepEqual(getTripPosition(first, cache, 25215)?.pos, [0, 43]);
clean.advance(28000);
assert.equal(clean.results().onTimePct, 100);
assert.equal(clean.results().finished, 3);
assert.equal(clean.results().arrived, 0);
console.log("Operations, schedule and passenger checks passed");

// In traffic the coach advances while losing time. An incident instead
// holds it at a platform. Mid-segment interpolation must respect both.
const traffic = createOperations([first], {
  live: true,
  seed: 1,
  incidents: [],
  peakSlowdown: 0.1,
  hourly: { B: 0 },
});
traffic.advance(25350);
const slow = traffic.vehicles()[0];
assert.equal(slow.delay, 30);
assert.ok(slow.pos[0] > 0 && slow.pos[0] < 0.5);
traffic.advance(25859);
assert.equal(traffic.results().finished, 0);
traffic.advance(25860);
assert.equal(traffic.results().finished, 1);
