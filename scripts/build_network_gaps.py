"""Score a frozen schedule and demand sample. No network calls or wall clock."""
import json
import math
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
RESEARCH = ROOT / "docs/research"
OUT = ROOT / "client/public/gotransit/derived/network_gaps.json"


def evaluate(data, row):
    stops = [data["stops"][i] for i in row["ids"]]
    a, b = row["markets"]
    share = data["transitSharePct"]
    demand = sum(row["commuters"]) * (share[a] + share[b]) / 100
    road = row["road"]
    minutes = math.ceil(road["seconds"] * 1.25 / 60) + 2 * (len(stops) - 2)
    current = row["go"]
    saved = current[0] - minutes if current else 0
    changes = current[1] - 1 if current else 0
    headway = 30 if demand >= 1000 else 60
    hours = (2 * minutes + 20) * 16 / headway * 312.5 * 1.1
    cost = [round(hours * rate) for rate in (150, 286)]
    rides = min(demand, 2 * 16 * 60 / headway * 55)
    per_ride = sum(cost) / (2 * 312.5 * rides) if rides else math.inf
    evidence = (int(bool(current)) + int(min(row["commuters"]) >= 100)
                + int(max(row["commuters"]) >= 1000))
    score = (30 * min(1, math.sqrt(demand / 1000))
             + 25 * max(0, min(1, saved / 60)) + 15 * min(1, changes / 2)
             + 20 * min(1, 25 / per_ride) + 10 * evidence / 3)
    names = [s["name"].removesuffix(" Bus").removesuffix(" GO").removesuffix(" Bus Terminal")
             for s in stops]
    return dict(id=row["ids"][0] + "-" + row["ids"][-1],
                headline=names[0] + " ↔ " + names[-1], mode="bus", stops=stops,
                current=dict(minutes=current[0], transfers=changes) if current else None,
                proposedMin=minutes, headway=headway, annualCost=cost,
                demand=round(demand, 2), costPerRide=round(per_ride, 2),
                confidence="medium" if evidence == 3 else "low", score=round(score, 2))


def main():
    data = json.loads((RESEARCH / "corridors.json").read_text())
    ranked = [(evaluate(data, c), c) for c in data["candidates"]]
    ranked.sort(key=lambda pair: -pair[0]["score"])
    gaps, markets, rows = [], set(), []
    segments = set()
    for g, c in ranked:
        market = tuple(sorted(c["markets"]))
        now = g["current"]
        legs = {tuple(sorted(pair)) for pair in zip(c["ids"], c["ids"][1:])}
        if c["direct"]:
            reason = f'Direct GO {c["direct"]}'
        elif not now:
            reason = "No observed journey"
        elif now["minutes"] <= g["proposedMin"]:
            reason = "No saving"
        elif market in markets:
            reason = "Same market as higher pick"
        elif legs & segments:
            reason = "Shared segment with higher pick"
        elif len(gaps) == 5:
            reason = "Below cutoff"
        else:
            reason = "Selected"
            markets.add(market)
            segments.update(legs)
            detail = data["context"].get(g["id"], {})
            g.update(detail)
            g["sources"] = {**data["sources"], **detail.get("sources", {}),
                            "OSRM road estimate": c["road"]["url"]}
            gaps.append(g)
        baseline = f'{now["minutes"]} / {now["transfers"]}' if now else "—"
        rows.append(f'| {g["headline"]} | {sum(c["commuters"])} | {g["demand"]} | {baseline} | '
                    f'{g["proposedMin"]} | {g["costPerRide"]} | {g["score"]} | {reason} |')
    print("\n".join(rows))
    assert len(gaps) == 5
    OUT.write_text(json.dumps(dict(asOf=data["accessed"], weekday=data["weekday"],
                                   count=len(gaps), gaps=gaps), indent=2, ensure_ascii=False) + "\n")


if __name__ == "__main__":
    main()
