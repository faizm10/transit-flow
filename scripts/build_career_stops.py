"""Build the career stop picker from the GO feed used in gap-finder.md.

Usage: python3 scripts/build_career_stops.py path/to/GO-GTFS.zip
"""
import csv
import io
import json
import sys
from collections import Counter, defaultdict
from pathlib import Path
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[1] / "client"
GAPS = ROOT / "public/gotransit/derived/network_gaps.json"


def nearby(a, b):
    # Same half-kilometre station catchment as the Gap Finder comparison.
    return ((a["lat"] - b["lat"]) * 111) ** 2 + ((a["lon"] - b["lon"]) * 80) ** 2 <= 0.25


def rows(feed, name):
    with feed.open(name + ".txt") as raw:
        yield from csv.DictReader(io.TextIOWrapper(raw, encoding="utf-8-sig"))


def build(feed):
    baseline = json.loads(GAPS.read_text())
    preferred = {s["code"] for gap in baseline["gaps"] for s in gap["stops"]}
    day = baseline["weekday"].replace("-", "")
    routes = {r["route_id"] for r in rows(feed, "routes") if r["route_type"] == "3"}
    trips = {t["trip_id"]: t["route_id"] in routes for t in rows(feed, "trips")
             if t["service_id"] == day}
    stops = {s["stop_id"]: dict(code=s["stop_id"], name=s["stop_name"],
             lat=float(s["stop_lat"]), lon=float(s["stop_lon"])) for s in rows(feed, "stops")}
    calls = defaultdict(set)
    bus = Counter()
    for row in rows(feed, "stop_times"):
        trip = row["trip_id"]
        if trip not in trips or row["pickup_type"] == row["drop_off_type"] == "1":
            continue
        code = row["stop_id"]
        calls[trip].add(code)
        if trips[trip]:
            bus[code] += 1
    if not preferred.issubset(bus):
        raise ValueError("The feed must cover all proposal stops on " + day)
    patterns = Counter(tuple(sorted(codes)) for codes in calls.values())
    serving = defaultdict(set)
    for i, pattern in enumerate(patterns):
        for code in pattern:
            serving[code].add(i)
    counts = list(patterns.values())
    result = []
    # Keep known proposal IDs, otherwise use the busiest matching platform.
    for code in sorted(bus, key=lambda k: (k not in preferred, -bus[k], k)):
        stop = stops[code]
        if code not in preferred and any(s["name"] == stop["name"] and nearby(s, stop)
                                         for s in result):
            continue
        visits = set()
        for other, services in serving.items():
            if nearby(stops[other], stop):
                visits.update(services)
        result.append({**stop, "calls": sum(counts[i] for i in visits), "patterns": sorted(visits)})
    print(day, len(bus), "platforms,", len(result), "locations")
    return sorted(result, key=lambda s: (s["name"], s["code"]))


if __name__ == "__main__":
    with ZipFile(sys.argv[1]) as feed:
        data = build(feed)
    out = ROOT / "lib/game/busStops.json"
    out.write_text("[\n" + ",\n".join(json.dumps(s, separators=(",", ":")) for s in data) + "\n]\n")
