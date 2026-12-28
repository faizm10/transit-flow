import { useEffect, useRef, useState } from "react";
import { ArrowUp, Plus, X } from "lucide-react";
import type { GapEndpoint } from "@/lib/networkGaps";
import { quote, maxRunMinutes, type Career } from "@/lib/game/career";
import { placed } from "@/lib/game/places";
import { Frequency } from "./Frequency";
import { TtcRivals } from "./TtcRivals";
import { fleetNeeded, runningTime, type Service } from "@/lib/game/economy";
import { busiestStops, customLine, hasFlow } from "@/lib/game/lines";
import { costs } from "@/lib/game/costs";
import { changed, detour, goService } from "@/lib/game/goLines";
import { Money } from "./Money";
import { nameSome } from "./nameSome";

interface BuilderProps {
  game: Career;
  /** GO's line with the player's changes. Null when starting a new line. */
  revised: Service | null;
  saveGoLine: (line: Service) => void;
  limit: number;
  editing?: string;
  reset: () => void;
  train: boolean;
  available: GapEndpoint[];
  snap: boolean;
  setSnap: (snap: boolean) => void;
  drop: (lat: number, lon: number) => void;

  picks: GapEndpoint[];
  setPicks: (stops: GapEndpoint[]) => void;
  select: (stop: GapEndpoint) => void;
  pending: boolean;
  legSeconds?: number[];
  path?: [number, number][];
  hasLine: (line: Service) => boolean;
  add: (line: Service) => void;
  name: string;
  setName: (name: string) => void;
  headway: number;
  setHeadway: (minutes: number) => void;
}

export function LineBuilder({
  game: g,
  revised,
  saveGoLine,
  limit,
  editing,
  reset,
  available,
  train,
  snap,
  setSnap,
  drop,
  picks,
  setPicks,
  select,
  pending,
  legSeconds,
  path,
  hasLine,
  add,
  name,
  setName,
  headway,
  setHeadway,
}: BuilderProps) {
  const [query, setQuery] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const ordered = useRef<HTMLOListElement>(null);
  useEffect(() => {
    // New stops join the end of a new line, but anywhere along GO's.
    if (ordered.current && !editing)
      ordered.current.scrollTop = ordered.current.scrollHeight;
  }, [picks.length, editing]);
  const words = query.toLowerCase().trim().split(/\s+/);
  const exact = available.find(
    (stop) => stop.code.toLowerCase() === query.trim().toLowerCase(),
  );
  const results = query.trim()
    ? (exact ? [exact] : available).filter((stop) => {
        const text = (stop.name + " " + stop.code).toLowerCase();
        return (
          !picks.some((s) => s.code === stop.code) &&
          words.every((w) => text.includes(w))
        );
      })
    : (train ? available : busiestStops).filter(
        (stop) => !picks.some((s) => s.code === stop.code),
      );
  const base = editing ? goService(editing) : null;
  const line = base ? revised : customLine(picks, legSeconds, train);
  const draft = base
    ? revised
    : line && {
        ...line,
        path: train ? undefined : path,
        name: name.trim() || line.name,
        headway,
        terminal: g.assets.terminals.includes(line.id),
        priority: g.assets.priority.includes(line.id),
      };
  const reused = new Set(g.lines.flatMap((s) => s.stops.map((p) => p.code)));
  const duplicate = draft && !base && hasLine(draft);
  const others = g.lines.filter((l) => l.id !== draft?.id);
  const q =
    draft && !duplicate ? quote({ ...g, lines: [...others, draft] }) : null;
  const same = draft && base && !changed(draft);
  const row = q?.rows.at(-1);
  function choose(stop: GapEndpoint) {
    select(stop);
    if (query.trim()) input.current?.focus();
    setQuery("");
  }
  function earlier(index: number) {
    const next = [...picks];
    [next[index - 1], next[index]] = [next[index], next[index - 1]];
    setPicks(next);
  }
  return (
    <div className="builder">
      <div className="tabs" role="group" aria-label="Map placement">
        <button aria-pressed={!snap} onClick={() => setSnap(false)}>
          Place anywhere
        </button>
        <button aria-pressed={snap} onClick={() => setSnap(true)}>
          Use existing
        </button>
      </div>
      <p>
        {snap
          ? "Tap a marker or search below."
          : train
            ? base
              ? "Tap anywhere to add a station."
              : "Tap anywhere to place stations. Track connects them in order."
            : base
              ? "Tap anywhere to add a stop."
              : "Tap anywhere to place bus stops. We’ll find roads between them."}{" "}
        {base ? "It joins the closest part of the line." : `Pick 2–${limit}.`}
      </p>
      {!base && (
        <label>
          Line name
          <input
            type="text"
            maxLength={48}
            value={name}
            placeholder={line?.name || "e.g. Airport Express"}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
      )}
      <div className="fieldrow">
        <b>
          Stops · {picks.length}/{limit}
        </b>
        {base
          ? !(draft && same) && (
              <button className="plain" onClick={reset}>
                Reset to GO
              </button>
            )
          : picks.length > 0 && (
              <button className="plain" onClick={() => setPicks([])}>
                Clear stops
              </button>
            )}
      </div>
      <ol ref={ordered} aria-label="Stops in order" aria-live="polite">
        {picks.map((stop, i) => (
          <li className="pick" key={stop.code}>
            <span className="stop-number">{i + 1}</span>
            {placed(stop) && !reused.has(stop.code) ? (
              <input
                type="text"
                aria-label={(train ? "Station " : "Stop ") + (i + 1) + " name"}
                maxLength={48}
                value={stop.name}
                onChange={(e) =>
                  setPicks(
                    picks.map((p, j) =>
                      i === j ? { ...p, name: e.target.value } : p,
                    ),
                  )
                }
              />
            ) : (
              <span>{stop.name}</span>
            )}
            {i > 0 && (
              <button
                onClick={() => earlier(i)}
                aria-label={"Move " + stop.name + " earlier"}
              >
                <ArrowUp size={18} />
              </button>
            )}
            <button
              onClick={() => select(stop)}
              aria-label={"Remove " + stop.name}
            >
              <X size={18} />
            </button>
          </li>
        ))}
      </ol>
      {picks.length < limit && (
        <>
          <label className="search-stop">
            {train ? "Search stations" : "Search bus stops"}
            <input
              ref={input}
              type="search"
              autoComplete="off"
              placeholder="Stop name or code"
              value={query}
              onKeyDown={(e) => {
                if (e.key === "Enter" && results.length === 1)
                  choose(results[0]);
              }}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
          {!query.trim() && (
            <details className="extras coordinates">
              <summary>Place by coordinates</summary>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const data = new FormData(e.currentTarget);
                  drop(Number(data.get("lat")), Number(data.get("lon")));
                  e.currentTarget.reset();
                }}
              >
                <div className="fieldrow">
                  <label>
                    Latitude
                    <input
                      name="lat"
                      type="number"
                      step="any"
                      min={-85.0511}
                      max={85.0511}
                      required
                      placeholder="43.65"
                    />
                  </label>
                  <label>
                    Longitude
                    <input
                      name="lon"
                      type="number"
                      step="any"
                      min={-180}
                      max={180}
                      required
                      placeholder="-79.38"
                    />
                  </label>
                </div>
                <button className="secondary wide" type="submit">
                  {train ? "Place station" : "Place bus stop"}
                </button>
              </form>
            </details>
          )}
          {(query.trim() || !draft) && (
            <div className="stop-results">
              {query.trim() ? (
                <p role="status">
                  {results.length
                    ? results.length > 6
                      ? "Showing 6 of " + results.length + " stops"
                      : results.length + " available"
                    : "No matching stops left. Try another name or code."}
                </p>
              ) : (
                <div className="eyebrow">
                  {train ? "Existing stations" : "Busy GO stops"}
                </div>
              )}
              {results.slice(0, 6).map((stop) => (
                <button
                  key={stop.code}
                  aria-label={"Add stop " + stop.name + " " + stop.code}
                  onClick={() => choose(stop)}
                >
                  <Plus size={16} aria-hidden />
                  <span>{stop.name}</span>
                  <small>{placed(stop) ? "Yours" : stop.code}</small>
                </button>
              ))}
            </div>
          )}
        </>
      )}
      {picks.some((s) => !s.name.trim()) && (
        <p role="status">Give each location a name.</p>
      )}
      {picks.length > 1 && !line && picks.every((s) => s.name.trim()) && (
        <p role="status">Choose distinct locations at least a metre apart.</p>
      )}
      {duplicate && (
        <p role="status" className="warning">
          Your plan already connects these endpoints. Choose a different start
          or end stop.
        </p>
      )}
      {draft && q && row && (
        <>
          <Frequency value={headway} change={setHeadway} />
          <p role="status">
            {train
              ? base
                ? "GO’s own track is free to use"
                : "Direct track · rented trains · 2,400 riders per set"
              : pending
                ? "Finding a road route…"
                : base && !path
                  ? detour(base.go!, picks)
                    ? "Road routing unavailable. The detour uses an estimated time."
                    : "Follows GO’s route"
                  : path
                    ? "Road route ready"
                    : "Road routing unavailable. Stops will be linked directly."}
          </p>
          <div className="line-forecast">
            <strong>
              {runningTime(draft)} min each way · {row.fleet.total}{" "}
              {train ? "trainsets" : "coaches"}
            </strong>
            {base && (
              <p>
                GO today: {runningTime(base)} min · {base.stops.length} stops ·
                about every {base.headway} min · {fleetNeeded(base).total}{" "}
                {train ? "trainsets" : "coaches"}
              </p>
            )}
            <div className="fieldrow">
              {base ? "Extra rides today" : "Estimated rides today"}{" "}
              <b>{row.paid.toLocaleString()}</b>
            </div>
            {base && (
              <div className="fieldrow">
                Added service today{" "}
                <Money
                  amount={row.service.total}
                  caption="Added service"
                  items={train ? ["trainHour", "track"] : ["busHour"]}
                  detail="Service beyond what GO already funds on this line."
                />
              </div>
            )}
            <p>
              {!base && !train && hasFlow(picks) && !picks.some(placed)
                ? "Based on regional commuting flows."
                : "Estimated using nearby residents and an assumed trip rate."}
            </p>
            {!!row.rivals.length && (
              <p>Shares riders with {nameSome(row.rivals)}.</p>
            )}
            {row.ttc && <TtcRivals {...row.ttc} />}
            {train && (
              <>
                <div className="eyebrow">Pay once to build</div>
                <div className="fieldrow">
                  New station{" "}
                  <Money
                    amount={costs.station.value}
                    caption="New station"
                    items={["station"]}
                    detail="Existing GO stations need no payment."
                  />
                </div>
                <div className="fieldrow">
                  Track per km{" "}
                  <Money
                    amount={costs.newTrack.value}
                    caption="Track per km"
                    items={["newTrack"]}
                    detail={
                      base
                        ? "Only where the line leaves GO’s own track."
                        : "Charged on the straight-line distance between stations."
                    }
                  />
                </div>
              </>
            )}
            <div className="eyebrow">
              {base ? "Network with this change" : "Network with this line"}
            </div>
            <div className="fieldrow">
              One-time purchases{" "}
              <Money
                amount={q.capital.total}
                caption="Purchases"
                items={
                  q.capital.building.total
                    ? ["station", "newTrack"]
                    : ["coach", "double"]
                }
                detail="Buses, stations and track stay with you. Rent trains by the day."
              />
            </div>
            {!!q.capital.rental && (
              <div className="fieldrow">
                Train rental / day{" "}
                <Money
                  amount={q.capital.rental}
                  caption="Train rental"
                  items={["locomotive", "coachRail"]}
                  detail="Game estimate. One locomotive and 12 cars spread over 30 years for each rented set."
                />
              </div>
            )}
            <div className={q.balance < 0 ? "fieldrow warning" : "fieldrow"}>
              Forecast daily profit{" "}
              <Money
                amount={q.balance}
                caption="Daily profit"
                detail="Fares less service and rentals, before any incident response."
              />
            </div>
            {q.capital.total > g.capital && (
              <p className="warning">
                {q.capital.building.total
                  ? "Not enough cash to build this yet. Save up with bus lines, start from existing stations or shorten the track."
                  : "Purchases exceed cash. Try more minutes between departures."}
              </p>
            )}
            {draft.minutes > maxRunMinutes && (
              <p className="warning">
                Split this route into trips under 12 hours each way.
              </p>
            )}
          </div>
          {same && others.length === g.lines.length ? (
            <p role="status">
              This matches GO’s service. Change stops or minutes to save it.
            </p>
          ) : (
            <button
              className="primary wide add-draft"
              disabled={pending || draft.minutes > maxRunMinutes}
              onClick={() => (base ? saveGoLine(draft) : add(draft))}
            >
              {!base
                ? "Add to plan"
                : same
                  ? "Restore GO service"
                  : "Save changes"}
            </button>
          )}
        </>
      )}
    </div>
  );
}
