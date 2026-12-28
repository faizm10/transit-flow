"""Build the editable GO lines for career mode. See docs/research/game-economy.md.

Run after build_career_stops.py and build_career_region.py, with the same feed:
python3 scripts/build_career_go_lines.py path/to/GO-GTFS.zip
"""
import json
import sys
from collections import Counter, defaultdict
from zipfile import ZipFile

from build_career_region import distance, seconds, simplify
from build_career_stops import GAPS, ROOT, nearby, rows

DAYS = {"weekday": json.loads(GAPS.read_text())["weekday"].replace("-", ""),
        "saturday": "20270109", "sunday": "20270110"}
SERVICE_DAY = 1920  # Minutes of departures in the game, counting both directions.


def catalogue(stops):
    """Match each platform to the location the player can select."""
    bus = json.loads((ROOT / "lib/game/busStops.json").read_text())
    rail = {s["code"]: s for s in json.loads((ROOT / "lib/game/stations.json").read_text())}
    known = {s["code"]: s for s in bus}
    by_name = defaultdict(list)
    for s in bus:
        by_name[s["name"]].append(s)

    def match(code, train):
        if train:
            return rail.get("go-" + code)
        if code in known:
            return known[code]
        stop = stops[code]
        return next((s for s in by_name[stop["name"]] if nearby(s, stop)), None)
    return match


def build(feed):
    routes = {r["route_id"]: r for r in rows(feed, "routes")}
    dates = {date: name for name, date in DAYS.items()}
    trips = {t["trip_id"]: t for t in rows(feed, "trips") if t["service_id"] in dates}
    stops = {s["stop_id"]: dict(name=s["stop_name"], lat=float(s["stop_lat"]),
                                lon=float(s["stop_lon"])) for s in rows(feed, "stops")}
    match = catalogue(stops)
    calls = defaultdict(list)
    for r in rows(feed, "stop_times"):
        if r["trip_id"] in trips:
            calls[r["trip_id"]].append((int(r["stop_sequence"]), r["stop_id"],
                                        seconds(r["arrival_time"]), seconds(r["departure_time"])))
    by_route = defaultdict(list)
    for key, visits in calls.items():
        visits.sort()
        t = trips[key]
        route = routes[t["route_id"]]
        by_route[route["route_short_name"]].append(dict(
            type=int(route["route_type"]), name=route["route_long_name"], shape=t["shape_id"],
            day=dates[t["service_id"]], visits=visits, pattern=tuple(v[1] for v in visits),
            minutes=(visits[-1][2] - visits[0][3]) / 60))

    result, wanted = [], {}
    for code, all_trips in by_route.items():
        weekday = [t for t in all_trips if t["day"] == "weekday"]
        if not weekday:
            continue
        # Use the version that covers the most of the route's service. Trips on
        # it are folded in. Other branches keep running as they are.
        counts = Counter(t["pattern"] for t in weekday)
        enough = 1 if weekday[0]["type"] == 2 else 0.85

        def covered(pattern):
            on = [stops[c] for c in pattern]
            near = {c: any(nearby(stops[c], s) for s in on)
                    for t in all_trips for c in t["pattern"]}
            return [t for t in all_trips
                    if sum(near[c] for c in t["pattern"]) >= enough * len(t["pattern"])]

        def service(pattern):
            return sum(t["minutes"] for t in covered(pattern) if t["day"] == "weekday")
        usual = [p for p, n in counts.items() if n >= max(2, 0.05 * len(weekday))]
        pattern = max(usual, key=lambda p: (round(service(p)), counts[p], p))
        same = sorted((t for t in weekday if t["pattern"] == pattern),
                      key=lambda t: t["minutes"])
        main = same[len(same) // 2]
        folded = covered(pattern)
        minutes = sum(t["minutes"] for t in folded if t["day"] == "weekday")
        picked = []
        for i, (_, stop, arrival, departure) in enumerate(main["visits"]):
            place = match(stop, main["type"] == 2)
            assert place, (code, stop, stops[stop])
            if any(p["code"] == place["code"] for p, *_ in picked):
                continue
            picked.append((place, stop, arrival if i else departure))
        wanted[main["shape"]] = []
        result.append(dict(
            route=code, name=main["name"], type=main["type"], shape=main["shape"],
            headway=max(1, min(240, round(SERVICE_DAY * main["minutes"] / minutes))),
            trips=sum(t["day"] == "weekday" for t in folded), total=len(weekday),
            shapes=sorted({t["shape"] for t in folded}), picked=picked))
    for p in rows(feed, "shapes"):
        if p["shape_id"] in wanted:
            wanted[p["shape_id"]].append((int(p["shape_pt_sequence"]), float(p["shape_pt_lon"]),
                                          float(p["shape_pt_lat"])))
    for line in result:
        shape = [(x, y) for _, x, y in sorted(wanted[line.pop("shape")])]
        at, index = [], 0
        picked = line.pop("picked")
        for _, stop, _ in picked:
            here = stops[stop]["lon"], stops[stop]["lat"]
            index = min(range(index, len(shape)), key=lambda j: distance(shape[j], here))
            at.append(index)
        path, vertices = [shape[at[0]]], [0]
        for a, b in zip(at, at[1:]):
            if b > a:
                path.extend(simplify(shape[a:b + 1])[1:])
            vertices.append(len(path) - 1)
        line["stops"] = [p["code"] for p, *_ in picked]
        line["at"] = vertices
        # Timetables round to the minute, so close stops can share a time.
        line["seconds"] = [max(30, b[2] - a[2]) for a, b in zip(picked, picked[1:])]
        line["path"] = path
    return sorted(result, key=lambda r: (r["type"], r["route"]))


if __name__ == "__main__":
    with ZipFile(sys.argv[1]) as feed:
        lines = build(feed)
    out = ROOT / "lib/game/goLines.json"
    out.write_text("[\n" + ",\n".join(json.dumps(s, separators=(",", ":")) for s in lines) + "\n]\n")
    for s in lines:
        print(s["route"], s["name"], len(s["stops"]), "stops", s["headway"], "min",
              sum(s["seconds"]) // 60, "min each way", f'{s["trips"]}/{s["total"]} trips')
