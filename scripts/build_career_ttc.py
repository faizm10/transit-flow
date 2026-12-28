"""Summarise TTC service for career mode. See docs/research/game-economy.md.

python3 scripts/build_career_ttc.py TTC-GTFS.zip
"""
import csv
import io
import json
import sys
from collections import Counter, defaultdict
from zipfile import ZipFile

from build_career_region import seconds, simplify
from build_career_stops import ROOT, rows

# Regular service in the December 21, 2026 feed, avoiding holiday schedules.
DAYS = ["2026-12-23", "2027-01-02", "2026-12-27"]
NAMES = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"]
WEEKDAY = [2, 5, 6]


def services(feed, date, weekday):
    day = date.replace("-", "")
    active = {r["service_id"] for r in rows(feed, "calendar")
              if r[NAMES[weekday]] == "1" and r["start_date"] <= day <= r["end_date"]}
    for r in rows(feed, "calendar_dates"):
        if r["date"] == day:
            (active.add if r["exception_type"] == "1" else active.discard)(r["service_id"])
    return active


def visits(feed, trips):
    # Half a gigabyte uncompressed, so avoid building a dict for every row.
    times = defaultdict(list)
    with feed.open("stop_times.txt") as raw:
        reader = csv.reader(io.TextIOWrapper(raw, encoding="utf-8-sig"))
        header = next(reader)
        trip, arrival, stop, order = (header.index(k) for k in
                                      ("trip_id", "arrival_time", "stop_id", "stop_sequence"))
        for r in reader:
            if r[trip] in trips:
                times[r[trip]].append((int(r[order]), r[stop], r[arrival]))
    return times


def build(feed):
    routes = {r["route_id"]: r for r in rows(feed, "routes")}
    active = [services(feed, date, w) for date, w in zip(DAYS, WEEKDAY)]
    trips = {t["trip_id"]: t for t in rows(feed, "trips")
             if any(t["service_id"] in ids for ids in active)}
    stops = {s["stop_id"]: (float(s["stop_lon"]), float(s["stop_lat"]))
             for s in rows(feed, "stops") if s["stop_lon"]}
    patterns = {}
    shapes = Counter()
    for key, calls in visits(feed, trips).items():
        calls.sort()
        trip = trips[key]
        start = seconds(calls[0][2])
        # Compare with player lines, which leave from 06:00 to before 22:00.
        if not 6 * 3600 <= start < 22 * 3600:
            continue
        item = patterns.setdefault((trip["route_id"], tuple(c[1] for c in calls)),
                                   dict(count=[0, 0, 0], minutes=[0] * len(calls)))
        for i, ids in enumerate(active):
            item["count"][i] += trip["service_id"] in ids
        for i, c in enumerate(calls):
            item["minutes"][i] += (seconds(c[2]) - start) / 60
        item["trips"] = item.get("trips", 0) + 1
        shapes[trip["route_id"], trip["shape_id"]] += 1

    # Short turns and garage trips add many rare patterns. Keep those with at
    # least one trip in twenty on their route.
    busiest = Counter()
    for (route, _), p in patterns.items():
        busiest[route] += p["trips"]
    points, index = [], {}
    result = []
    dropped = 0
    for (route, codes), p in sorted(patterns.items()):
        if p["trips"] < 0.05 * busiest[route]:
            dropped += p["trips"]
            continue
        line = []
        for code, minutes in zip(codes, p["minutes"]):
            # About 100 m, enough for walking distance to either platform.
            x, y = stops[code]
            point = round(x * 800), round(y * 1110)
            if point not in index:
                index[point] = len(points)
                points.append(point)
            if not line or line[-1][0] != index[point]:
                line.append([index[point], round(minutes / p["trips"])])
        r = routes[route]
        result.append(dict(route=r["route_short_name"], name=r["route_long_name"],
                           rapid=r["route_type"] == "1" or r["route_short_name"] in ("5", "6"),
                           trips=p["count"], stops=[a for a, _ in line], minutes=[b for _, b in line]))
    # Weekday visits within 500 m of each stop in the need layer.
    calls = {}
    for s in json.loads((ROOT / "lib/game/busStops.json").read_text()):
        near = {i for i, (x, y) in enumerate(points)
                if ((x / 800 - s["lon"]) * 80) ** 2 + ((y / 1110 - s["lat"]) * 111) ** 2 <= 0.25}
        total = sum(p["trips"][0] for p in result if not near.isdisjoint(p["stops"]))
        if total:
            calls[s["code"]] = total
    write(ROOT / "lib/game/ttc.json", dict(dates=DAYS, points=points, patterns=result, calls=calls))

    # Draw the busiest shape on each route.
    chosen = {}
    for (route, shape), n in shapes.most_common():
        chosen.setdefault(route, shape)
    paths = {shape: [] for shape in chosen.values()}
    for p in rows(feed, "shapes"):
        if p["shape_id"] in paths:
            paths[p["shape_id"]].append((int(p["shape_pt_sequence"]),
                                         float(p["shape_pt_lon"]), float(p["shape_pt_lat"])))
    features = []
    for route, shape in sorted(chosen.items()):
        r = routes[route]
        path = [(round(x, 5), round(y, 5)) for _, x, y in sorted(paths[shape])]
        rapid = r["route_type"] == "1" or r["route_short_name"] in ("5", "6")
        features.append(dict(rapid=rapid, color="#" + r["route_color"] if rapid else None,
                             path=simplify(path)))
    write(ROOT / "public/gotransit/derived/career_ttc.json", features)
    print(len(result), "patterns,", len(points), "points,", len(calls), "GO stops nearby.",
          "Trips by day", [sum(p["trips"][i] for p in result) for i in range(3)],
          "dropped", dropped, "of", sum(busiest.values()))


def write(path, data):
    path.write_text(json.dumps(data, separators=(",", ":")) + "\n")


if __name__ == "__main__":
    sys.setrecursionlimit(5000)
    with ZipFile(sys.argv[1]) as archive:
        build(archive)
