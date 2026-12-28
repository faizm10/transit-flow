import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { begin, finish, newCareer, quote } from "../../lib/game/career";
import { customLine, opportunities, validStop } from "../../lib/game/lines";
import { place, trainStations } from "../../lib/game/places";
import { readCareer } from "../../lib/game/save";
import { needZones } from "../../lib/game/need";
import { withoutLines, type Weekday } from "../../lib/game/weekday";
import {
  changed,
  detour,
  editGoLine,
  goLines,
  goService,
  insertStop,
  maxGoStops,
  onGoTrack,
  replacedShapes,
} from "../../lib/game/goLines";
import type { Service } from "../../lib/game/economy";

const game = newCareer("Realistic", 7);
const plan = (...lines: Service[]) => ({ ...game, lines });
const station = (name: string) => trainStations.find((s) => s.name === name)!;
const same = (route: string) => {
  const { stops, headway } = goService(route);
  return editGoLine(route, stops, headway)!;
};

// All 37 bus routes and seven train lines can be edited.
assert.equal(goLines.filter((l) => l.type === 3).length, 37);
assert.equal(goLines.filter((l) => l.type === 2).length, 7);
for (const line of goLines) {
  const base = goService(line.route);
  assert.ok(base.stops.every(validStop), line.route);
  assert.ok(base.stops.length <= maxGoStops);
  assert.equal(base.legSeconds!.length, base.stops.length - 1);
  assert.equal(line.at.at(-1), line.path.length - 1);

  // GO's own service is not the player's money, and cutting it never pays.
  assert.ok(!changed(same(line.route)));
  const unchanged = quote(plan(same(line.route)));
  assert.equal(unchanged.balance, 0);
  assert.equal(unchanged.capital.total, 0);
  assert.equal(unchanged.net, 0);
  const less = quote(plan({ ...base, headway: 240 }));
  assert.ok(less.balance <= 0 && less.capital.total === 0, line.route);
  assert.equal(less.expenses, 0);
}

// More trains cost only the difference, on track that is already there.
const milton = goService("MI");
const more = quote(plan({ ...milton, headway: 30 }));
assert.ok(more.net > 0 && more.expenses > 0 && more.capital.rental > 0);
assert.equal(more.capital.building.total, 0);

// An existing station on the line is free. A new one is not.
const bloor = station("Bloor GO");
assert.ok(onGoTrack("MI", bloor, milton.stops[0]));
const withBloor = editGoLine(
  "MI",
  insertStop(milton.stops, bloor),
  milton.headway,
)!;
assert.equal(withBloor.stops[1].code, bloor.code);
assert.ok(withBloor.minutes > milton.minutes);
const stopping = quote(plan(withBloor));
assert.equal(stopping.capital.total, 0);
assert.ok(stopping.net > 0 && stopping.net < 2000);
const [a, b] = milton.path!.slice(20, 22);
const infill = place((a[1] + b[1]) / 2, (a[0] + b[0]) / 2, "Infill");
const built = quote(
  plan(editGoLine("MI", insertStop(milton.stops, infill), milton.headway)!),
);
assert.equal(built.capital.building.newStations, 1);
assert.equal(built.capital.building.km, 0);
const away = editGoLine(
  "MI",
  insertStop(milton.stops, station("Oakville GO")),
  milton.headway,
)!;
assert.ok(quote(plan(away)).capital.building.km > 1);

// Dropping a far terminal does not speed up everyone else's trip.
const kitchener = goService("KI");
const shorter = editGoLine(
  "KI",
  kitchener.stops.slice(0, -1),
  kitchener.headway,
)!;
assert.ok(shorter.minutes < kitchener.minutes);
assert.ok(quote(plan(shorter)).net < 0);

// Buses use roads only where they leave GO's route.
const forty = goService("40");
assert.equal(detour("40", forty.stops), null);
const off = place(43.7, -79.9, "Farm");
const wide = insertStop(forty.stops, off);
const at = wide.indexOf(off);
assert.deepEqual(detour("40", wide), { from: at - 1, to: at + 1 });
const road: [number, number][] = [
  [-79.9, 43.6],
  [-79.9, 43.7],
];
const routed = editGoLine("40", wide, 20, {
  path: road,
  legSeconds: [600, 700],
})!;
assert.equal(routed.legSeconds![at], 844);
assert.ok(routed.path!.includes(road[1]));
assert.equal(routed.legSeconds!.at(-1), forty.legSeconds!.at(-1));

// A parallel player line shares only with what was added.
const express = customLine(
  [station("Milton GO"), station("Union Station GO")],
  undefined,
  true,
)!;
const alone = quote(plan(express)).rows[0].demand;
assert.equal(quote(plan(express, same("MI"))).rows[0].demand, alone);
assert.ok(
  quote(plan(express, { ...milton, headway: 15 })).rows[0].demand < alone,
);

// The player's version replaces those trips on the map and in Need.
const day = JSON.parse(
  readFileSync("public/gotransit/derived/career_weekday.json", "utf8"),
) as Weekday;
const left = withoutLines(day, replacedShapes(["LW"]));
assert.equal(day.trips.length - left.trips.length, 75);
assert.ok(Object.values(left.lines).some((l) => l.route === "LW"));
assert.deepEqual(needZones("go", [same("40")]), needZones("go", []));

// A day settles on the change, and saves survive a reload.
const running = begin(plan({ ...milton, headway: 45 }, opportunities[0]));
assert.equal(running.phase, "run");
const done = finish(running);
assert.equal(done.railDays, 0);
assert.ok(done.history[0].gross > 0);
assert.deepEqual(readCareer(JSON.stringify(done))!.lines, done.lines);
const cut = finish(begin(plan({ ...milton, headway: 240 })));
assert.ok(cut.history[0].revenue < 0 && cut.lifetimeRides === 0);
assert.ok(cut.trust < done.trust);
assert.ok(readCareer(JSON.stringify(cut)));
const long = plan({ ...goService("33"), headway: 30 });
assert.ok(readCareer(JSON.stringify(long)));
for (const bad of [
  { ...milton, go: "nope" },
  { ...milton, id: "go-LE" },
  { ...milton, vehicle: "coach" as const },
])
  assert.equal(readCareer(JSON.stringify(plan(bad))), null);
assert.equal(
  readCareer(JSON.stringify({ ...plan(milton), network: "empty" })),
  null,
);
console.log("GO line edits passed");
