"""Rebuild GO paths and 2021 Census catchments. See docs/research/game-economy.md.

python3 scripts/build_career_region.py GO-GTFS.zip 2021_92-151_X.zip
"""
import csv
import io
import json
import math
import sys
from collections import Counter, defaultdict
from zipfile import ZipFile

from build_career_stops import ROOT, GAPS, rows


def population(archive, stops):
    # All blocks within a DA share its representative point. Count each once.
    areas = Counter()
    with archive.open("2021_92-151_X.csv") as source:
        reader = csv.DictReader(io.TextIOWrapper(source, encoding="latin-1"))
        for r in reader:
            if r["PRUID_PRIDU"] == "35" and r["DBPOP2021_IDPOP2021"]:
                point = float(r["DARPLAT_ADLAT"]), float(r["DARPLONG_ADLONG"])
                areas[point] += int(r["DBPOP2021_IDPOP2021"])
    # Coarse 1 km cells for the catchments of player-placed stops. Points
    # sharing a cell count once even when two stations serve that cell.
    grid = Counter()
    for (lat, lon), count in areas.items():
        if count:
            grid[(round(lon * 80), round(lat * 111))] += count
    cells = [[x, y, v] for (x, y), v in sorted(grid.items())]
    (ROOT / "lib/game/residents.json").write_text(json.dumps(cells, separators=(",", ":")) + "\n")
    residents = Counter()
    for (lat, lon), count in areas.items():
        best = None
        distance = 2.0
        for s in stops:
            if abs(s["lat"] - lat) > 0.02:
                continue
            km = math.hypot((s["lat"] - lat) * 111, (s["lon"] - lon) * 80)
            if km < distance:
                best, distance = s["code"], km
        if best and count:
            residents[best] += count
    print(len(residents), "populated catchments,", sum(residents.values()), "people")
    return dict(sorted(residents.items()))


def seconds(clock):
    h, m, s = map(int, clock.split(":"))
    return 3600 * h + 60 * m + s


def distance(a, b):
    return math.hypot((a[0] - b[0]) * 80000, (a[1] - b[1]) * 111000)


def simplify(points):
    # Drop vertices within 12 metres of a segment, retaining sharp turns.
    first, last = points[0], points[-1]
    dx, dy = (last[0] - first[0]) * 80000, (last[1] - first[1]) * 111000
    largest = 12
    split = None
    for i, (x, y) in enumerate(points[1:-1], 1):
        u, v = (x - first[0]) * 80000, (y - first[1]) * 111000
        t = max(0, min(1, (u*dx + v*dy) / max(1, dx*dx + dy*dy)))
        d = math.hypot(u - dx*t, v - dy*t)
        if d > largest:
            largest, split = d, i
    if split is None:
        return [first, last]
    return simplify(points[:split+1])[:-1] + simplify(points[split:])


def timetable(feed, date):
    routes = {r["route_id"]: r for r in rows(feed, "routes")}
    trips = {t["trip_id"]: t for t in rows(feed, "trips")
             if t["service_id"] == date.replace("-", "")}
    points = {t["shape_id"]: [] for t in trips.values()}
    for p in rows(feed, "shapes"):
        if p["shape_id"] in points:
            points[p["shape_id"]].append((int(p["shape_pt_sequence"]),
                                           float(p["shape_pt_lon"]), float(p["shape_pt_lat"])))
    shapes = {key: [(x, y) for _, x, y in sorted(line)] for key, line in points.items()}
    stops = {s["stop_id"]: (float(s["stop_lon"]), float(s["stop_lat"])) for s in rows(feed, "stops")}
    times = defaultdict(list)
    for row in rows(feed, "stop_times"):
        if row["trip_id"] in trips:
            times[row["trip_id"]].append((int(row["stop_sequence"]), row["stop_id"],
                seconds(row["arrival_time"]), seconds(row["departure_time"])))
    if date == json.loads(GAPS.read_text())["weekday"]:
        ids = {code for key, visits in times.items()
               if routes[trips[key]["route_id"]]["route_type"] == "2"
               for _, code, *_ in visits}
        stations = [dict(code="go-" + r["stop_id"], name=r["stop_name"],
                         lat=float(r["stop_lat"]), lon=float(r["stop_lon"]))
                    for r in rows(feed, "stops") if r["stop_id"] in ids]
        stations.sort(key=lambda s: s["name"])
        (ROOT / "lib/game/stations.json").write_text(json.dumps(stations, indent=2) + "\n")
    # Store each shape once. The clock includes arrival and departure so that
    # scheduled dwell is visible. Project in order, including on loop routes.
    anchor = defaultdict(set)
    projection = {}
    lines = {}
    departures = []
    for key, t in sorted(trips.items()):
        r = routes[t["route_id"]]
        sid = t["shape_id"]
        shape = shapes[sid]
        lines.setdefault(sid, dict(route=r["route_short_name"],
                                type=int(r["route_type"]), path=shape))
        calls = sorted(times[key])
        clock = []
        index = 0
        for _, code, arrival, departure in calls:
            visit = sid, code, index
            if visit not in projection:
                projection[visit] = min(range(index, len(shape)), key=lambda j: distance(shape[j], stops[code]))
            index = projection[visit]
            clock.append([arrival, departure, index])
        clock[0][2], clock[-1][2] = 0, len(shape)-1
        assert len(clock) >= 2 and all(a[1] <= b[0] for a,b in zip(clock, clock[1:]))
        anchor[sid].update(c[2] for c in clock)
        departures.append([sid, clock])
    # Never simplify away a timed stop, even on straight roads.
    mapping = {}
    for sid, line in lines.items():
        path = [line["path"][0]]
        prev = 0
        mapping[sid, 0] = 0
        for i in sorted(anchor[sid] - {0}):
            path.extend(simplify(line["path"][prev:i+1])[1:])
            mapping[sid, i] = len(path)-1
            prev = i
        line["path"] = path
    for sid, clock in departures:
        for call in clock:
            call[2] = mapping[sid, call[2]]
    print(date, len(lines), "paths,", Counter(lines[s]["type"] for s,_ in departures), "trips")
    return dict(date=date, lines=lines, trips=departures)


if __name__ == "__main__":
    stops = json.loads((ROOT / "lib/game/busStops.json").read_text())
    with ZipFile(sys.argv[2]) as census:
        data = population(census, stops)
        (ROOT / "lib/game/population.json").write_text(json.dumps(data, indent=2) + "\n")
    with ZipFile(sys.argv[1]) as archive:
        days = {"weekday": json.loads(GAPS.read_text())["weekday"],
                "saturday": "2027-01-09", "sunday": "2027-01-10"}
        for name, date in days.items():
            day = timetable(archive, date)
            out = ROOT / f"public/gotransit/derived/career_{name}.json"
            out.write_text(json.dumps(day, separators=(",", ":")) + "\n")
