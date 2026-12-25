/**
 * Feed comparison: what a rider would call a change, and what they would not.
 *
 * Feeds are built in memory as real zips, so these exercise the same path an
 * uploaded file takes. Run: npm run test:node
 */

import { strict as assert } from "node:assert";
import { existsSync, readFileSync } from "node:fs";
import { zipSync } from "fflate";
import { countItems, diffFeeds, isRouteChanged } from "../../lib/gtfsCompare/diff";
import { pickTypicalDates, summarizeFeed } from "../../lib/gtfsCompare/summarize";
import { describeRoute, headline } from "../../lib/gtfsCompare/describe";
import { CHANGE_KINDS, groupByHour, groupByPlace } from "../../lib/gtfsCompare/places";
import type { FeedDiff, FeedSummary } from "../../lib/gtfsCompare/types";

let count = 0;
async function test(name: string, run: () => void | Promise<void>): Promise<void> {
  try {
    await run();
    count++;
    console.log(`  ok   ${name}`);
  } catch (err) {
    console.error(` FAIL  ${name}`);
    throw err;
  }
}

/** [trip id, route id, service id, [stop, time][]] */
type TestTrip = [string, string, string, [string, string][]];

const BASE = {
  "agency.txt": "agency_id,agency_name,agency_url,agency_timezone\nA,Test Transit,https://example.com,America/Toronto\n",
  "stops.txt":
    "stop_id,stop_name,stop_lat,stop_lon,parent_station\n" +
    "a,Alpha,43.60,-79.40,\nb,Beta,43.70,-79.40,\nc,\"Gamma, East\",43.80,-79.40,\nd,Delta,43.90,-79.40,\n",
  "routes.txt": "route_id,agency_id,route_short_name,route_long_name,route_type,route_color\nspring-1,A,1,Main,3,00aa00\n",
  // 2026-06-01 is a Monday; no weekend service unless a test adds it.
  "calendar.txt":
    "service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date\n" +
    "wk,1,1,1,1,1,0,0,20260601,20260626\n",
};

const TRIPS: TestTrip[] = [
  ["t1", "spring-1", "wk", [["a", "07:00:00"], ["b", "07:10:00"], ["c", "07:20:00"]]],
  ["t2", "spring-1", "wk", [["a", "08:00:00"], ["b", "08:10:00"], ["c", "08:20:00"]]],
  ["t3", "spring-1", "wk", [["a", "25:10:00"], ["b", "25:20:00"], ["c", "25:30:00"]]],
];

function zip(trips: TestTrip[], files: Record<string, string | null> = {}, folder = ""): File {
  const all: Record<string, string | null> = {
    ...BASE,
    "trips.txt": "route_id,service_id,trip_id\n" + trips.map(([id, r, s]) => `${r},${s},${id}\n`).join(""),
    // Written last call first: GO's own feed is not in stop order.
    "stop_times.txt":
      "trip_id,arrival_time,departure_time,stop_id,stop_sequence\n" +
      trips
        .flatMap(([id, , , calls]) => calls.map(([stop, t], i) => `${id},${t},${t},${stop},${i + 1}\n`).reverse())
        .join(""),
    ...files,
  };
  const entries: Record<string, Uint8Array> = {};
  for (const [name, text] of Object.entries(all)) {
    if (text !== null) entries[folder + name] = new TextEncoder().encode(text);
  }
  return new File([zipSync(entries) as unknown as BlobPart], "feed.zip");
}

const summarize = (trips = TRIPS, files: Record<string, string | null> = {}, folder = "") =>
  summarizeFeed(zip(trips, files, folder));
const base = await summarize();
const weekday = (diff: FeedDiff, i = 0) => diff.routes[i].days.weekday;
/** The base trips, with one of them replaced. */
const withTrip = (index: number, trip: TestTrip) => TRIPS.map((t, i) => (i === index ? trip : t));

console.log("\nFeed comparison");

await test("identical feeds report no changes", async () => {
  const diff = diffFeeds(base, await summarize());
  assert.equal(diff.identical, true);
});

await test("new route and trip IDs alone are not a change", async () => {
  const diff = diffFeeds(
    base,
    await summarize(TRIPS.map(([id, , s, calls]) => [`x${id}`, "fall-1", s, calls]), {
      "routes.txt": BASE["routes.txt"].replace("spring-1", "fall-1"),
    })
  );
  assert.equal(diff.identical, true);
});

await test("the same line under two schedule periods is one route", async () => {
  const feed = await summarize(
    [TRIPS[0], ["t9", "summer-1", "later", TRIPS[1][3]]],
    {
      "routes.txt": BASE["routes.txt"] + "summer-1,A,1,Main,3,00aa00\n",
      "calendar.txt": BASE["calendar.txt"] + "later,1,1,1,1,1,0,0,20260629,20260703\n",
    }
  );
  assert.equal(feed.routes.length, 1);
  assert.equal(feed.routes[0].id, "summer-1");
});

await test("different routes sharing a number stay separate", async () => {
  const feed = await summarize(
    [TRIPS[0], ["t9", "other", "wk", TRIPS[1][3]]],
    { "routes.txt": BASE["routes.txt"] + "other,A,1,Harbour shuttle,3,\n" }
  );
  assert.equal(feed.routes.length, 2);
  assert.equal(diffFeeds(feed, feed).identical, true);
});

await test("added and removed departures", async () => {
  const extra: TestTrip = ["t4", "spring-1", "wk", [["a", "12:00:00"], ["b", "12:10:00"], ["c", "12:20:00"]]];
  const more = await summarize([...TRIPS, extra]);
  const grew = weekday(diffFeeds(base, more));
  assert.deepEqual(grew.added, [{ from: "Alpha", to: "Gamma, East", items: [43200] }]);
  assert.equal(grew.removed.length, 0);
  assert.deepEqual([grew.oldTrips, grew.newTrips], [3, 4]);
  assert.deepEqual(weekday(diffFeeds(more, base)).removed[0].items, [43200]);
});

await test("a small shift is retimed; a large one is removed and added", async () => {
  const shift = (h: string) =>
    summarize(withTrip(1, ["t2", "spring-1", "wk", [["a", `${h}:00`], ["b", "10:00:00"], ["c", "10:20:00"]]]));
  const small = weekday(diffFeeds(base, await shift("08:06")));
  assert.deepEqual(small.retimed[0].items, [{ from: 28800, to: 29160 }]);
  assert.equal(countItems(small.added) + countItems(small.removed), 0);
  const large = weekday(diffFeeds(base, await shift("09:30")));
  assert.equal(large.retimed.length, 0);
  assert.deepEqual([countItems(large.added), countItems(large.removed)], [1, 1]);
});

await test("same departure, later arrival and a dropped stop", async () => {
  const day = weekday(
    diffFeeds(base, await summarize(withTrip(1, ["t2", "spring-1", "wk", [["a", "08:00:00"], ["c", "08:25:00"]]])))
  );
  assert.deepEqual(day.adjusted[0].items, [
    { departure: 28800, oldArrival: 30000, newArrival: 30300, stopsAdded: [], stopsRemoved: ["Beta"] },
  ]);
  // Other trips still call there, so the route itself has not lost the stop.
  assert.deepEqual(day.stopsRemoved, []);
});

await test("a time change at a middle stop is noticed", async () => {
  const day = weekday(
    diffFeeds(
      base,
      await summarize(withTrip(1, ["t2", "spring-1", "wk", [["a", "08:00:00"], ["b", "08:12:00"], ["c", "08:20:00"]]]))
    )
  );
  assert.equal(countItems(day.adjusted), 1);
});

await test("a new terminus is a reroute, not a cancellation", async () => {
  const day = weekday(
    diffFeeds(
      base,
      await summarize(TRIPS.map(([id, r, s, calls]) => [id, r, s, [...calls.slice(0, 2), ["d", calls[2][1]]]]))
    )
  );
  assert.equal(countItems(day.added) + countItems(day.removed), 0);
  assert.equal(day.rerouted.length, 1);
  assert.deepEqual([day.rerouted[0].oldTo, day.rerouted[0].to], ["Gamma, East", "Delta"]);
  assert.deepEqual([day.stopsAdded, day.stopsRemoved], [["Delta"], ["Gamma, East"]]);
});

await test("added, removed and renamed routes", async () => {
  const two = await summarize([...TRIPS, ["x1", "r2", "wk", TRIPS[0][3]]], {
    "routes.txt": BASE["routes.txt"] + "r2,A,2,Second,3,\n",
  });
  assert.equal(diffFeeds(base, two).routes.find((r) => r.shortName === "2")?.status, "added");
  assert.equal(diffFeeds(two, base).routes.find((r) => r.shortName === "2")?.status, "removed");
  const renamed = diffFeeds(base, await summarize(TRIPS, { "routes.txt": BASE["routes.txt"].replace("Main", "Main Street") }));
  assert.equal(renamed.routes.length, 1);
  assert.equal(renamed.routes[0].oldName, "Main");
  assert.ok(isRouteChanged(renamed.routes[0], "weekday"));
});

await test("stops: new ID in place, renamed, moved", async () => {
  const stops = BASE["stops.txt"];
  const reissued = await summarize(
    TRIPS.map(([id, r, s, calls]) => [id, r, s, calls.map(([stop, t]) => [stop === "b" ? "b2" : stop, t])]),
    { "stops.txt": stops.replace("b,Beta", "b2,Beta") }
  );
  assert.equal(diffFeeds(base, reissued).identical, true);
  const renamed = diffFeeds(base, await summarize(TRIPS, { "stops.txt": stops.replace("Beta", "Beta Station") }));
  assert.equal(renamed.stops.renamed[0].oldName, "Beta");
  const moved = diffFeeds(base, await summarize(TRIPS, { "stops.txt": stops.replace("43.70", "43.701") }));
  assert.equal(moved.stops.moved[0].meters, 111);
});

await test("platform changes inside a station are ignored", async () => {
  const stops = BASE["stops.txt"] + "p1,Beta Platform 1,43.70,-79.40,b\np2,Beta Platform 2,43.70,-79.40,b\n";
  const at = (platform: string) =>
    summarize(
      TRIPS.map(([id, r, s, calls]) => [id, r, s, calls.map(([stop, t]) => [stop === "b" ? platform : stop, t])]),
      { "stops.txt": stops }
    );
  assert.equal(diffFeeds(await at("p1"), await at("p2")).identical, true);
});

await test("a typical date skips holidays and short bumps", () => {
  const trips = new Map([
    ["20260601", 90], // busier opening Monday
    ["20260602", 80], ["20260603", 80], ["20260604", 80],
    ["20260605", 30], // holiday
    ["20260606", 40],
  ]);
  assert.deepEqual(pickTypicalDates(trips), { weekday: "20260604", saturday: "20260606", sunday: null });
});

await test("feeds with only calendar_dates.txt, and no weekend service", async () => {
  const feed = await summarize(TRIPS, {
    "calendar.txt": null,
    "calendar_dates.txt": "service_id,date,exception_type\nwk,20260601,1\nwk,20260602,1\n",
  });
  assert.deepEqual(feed.dates, { weekday: "20260602", saturday: null, sunday: null });
  assert.deepEqual([feed.start, feed.end], ["20260601", "20260602"]);
});

await test("frequencies.txt expands into departures", async () => {
  const feed = await summarize([TRIPS[0]], {
    "frequencies.txt": "trip_id,start_time,end_time,headway_secs\nt1,06:00:00,07:00:00,1200\n",
  });
  const departures = feed.routes[0].trips.weekday.filter((_, i) => i % 4 === 1);
  assert.deepEqual(departures, [21600, 22800, 24000]);
});

await test("a feed nested in a folder", async () => {
  assert.equal(diffFeeds(base, await summarize(TRIPS, {}, "google_transit/")).identical, true);
});

await test("bad files fail with a readable message", async () => {
  await assert.rejects(summarizeFeed(new File(["hello, not a zip at all, sorry"], "x.zip")), /could not be opened as a zip/);
  await assert.rejects(summarize(TRIPS, { "stops.txt": null }), /missing stops\.txt/);
  await assert.rejects(summarize(TRIPS, { "calendar.txt": null }), /no trips on any date/);
});

await test("changes group by place, both directions together", async () => {
  const back: TestTrip = ["t5", "spring-1", "wk", [["c", "09:00:00"], ["b", "09:10:00"], ["a", "09:20:00"]]];
  const late: TestTrip = ["t6", "spring-1", "wk", [["c", "24:30:00"], ["b", "24:40:00"], ["a", "24:50:00"]]];
  const short: TestTrip = ["t2", "spring-1", "wk", [["a", "08:00:00"], ["b", "08:10:00"]]];
  const [main, other] = groupByPlace(weekday(diffFeeds(base, await summarize([...withTrip(1, short), back, late]))));
  assert.deepEqual(main.ends, ["Gamma, East", "Alpha"]);
  assert.deepEqual(main.directions[0].changes.map((c) => c.time), [32400, 88200]);
  assert.equal(groupByHour(main.directions[0].changes).length, 2);
  assert.deepEqual(other.directions[0].changes, [
    { kind: "rerouted", time: 28800, note: "Previously ended at Gamma, East" },
  ]);
});

const goPath = (name: string) => `public/gotransit/compare/${name}.json`;
if (existsSync(goPath("2026-05")) && existsSync(goPath("2026-08"))) {
  await test("GO May to August 2026: route 43 is the only new route", () => {
    const load = (name: string) => JSON.parse(readFileSync(goPath(name), "utf8")) as FeedSummary;
    const diff = diffFeeds(load("2026-05"), load("2026-08"));
    assert.deepEqual(diff.routes.filter((r) => r.status !== "kept").map((r) => [r.shortName, r.status]), [["43", "added"]]);
    // Regrouping for display must neither lose nor repeat a change.
    for (const route of diff.routes) {
      for (const day of Object.values(route.days)) {
        const places = groupByPlace(day);
        const changes = places.flatMap((p) => p.directions.flatMap((d) => d.changes));
        for (const kind of CHANGE_KINDS) {
          assert.equal(changes.filter((c) => c.kind === kind).length, countItems(day[kind]), `${route.shortName} ${kind}`);
        }
        const keys = places.map((p) => [...p.ends].sort().join("|"));
        assert.equal(new Set(keys).size, keys.length);
      }
    }
    const total = (side: "oldTrips" | "newTrips") => diff.routes.reduce((n, r) => n + r.days.weekday[side], 0);
    assert.deepEqual([total("oldTrips"), total("newTrips")], [1648, 1790]);
    assert.equal(headline(diff.routes, "weekday"), "Weekday service grows by 142 trips, and route 43 is new.");
    // Route 43 only runs on weekdays, so it is not Saturday news.
    assert.equal(headline(diff.routes, "saturday"), "Saturday service shrinks by 17 trips.");
    const route43 = diff.routes.find((r) => r.shortName === "43")!;
    assert.equal(describeRoute(route43, "saturday"), "New route, not on Saturdays");
  });
}

console.log(`\n${count} comparison checks passed\n`);
