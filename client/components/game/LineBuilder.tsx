import { useEffect, useRef, useState } from "react";
import { ArrowUp, Landmark, Plus, X } from "lucide-react";
import type { GapEndpoint } from "@/lib/networkGaps";
import { quote, type Career } from "@/lib/game/career";
import { costs } from "@/lib/game/costs";
import { annual, runningTime, type Service } from "@/lib/game/economy";
import {
  busiestStops,
  busStops,
  customLine,
  hasFlow,
  maxStops,
} from "@/lib/game/lines";
import { Money } from "./Money";

export function CouncilRequest({
  apply,
  disabled,
  draft,
}: {
  apply: () => void;
  disabled?: boolean;
  draft?: boolean;
}) {
  return (
    <div className="request council">
      <strong>
        <Landmark size={17} aria-hidden /> Council grant
      </strong>
      <div className="cost-note">
        Up to{" "}
        <Money
          amount={costs.coach.value}
          caption="Council grant limit"
          items={["coach"]}
          detail="One application per year. The grant covers new buses for this line up to the price of one coach. Removing the line cancels the credit."
        />{" "}
        for new buses. Apply once per year.
      </div>
      <p>
        Requires 50% approval, two new rides per service hour and a balanced
        budget after funding.
      </p>
      <button className="primary wide" disabled={disabled} onClick={apply}>
        Request council funding
      </button>
      {draft && <p>The line joins your plan even if council declines.</p>}
    </div>
  );
}

interface BuilderProps {
  game: Career;
  picks: GapEndpoint[];
  setPicks: (stops: GapEndpoint[]) => void;
  select: (stop: GapEndpoint) => void;
  pending: boolean;
  legSeconds?: number[];
  path?: [number, number][];
  hasLine: (line: Service) => boolean;
  add: (line: Service, submit?: boolean) => void;
  name: string;
  setName: (name: string) => void;
  headway: number;
  setHeadway: (minutes: number) => void;
}

export function LineBuilder({
  game: g,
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
    if (ordered.current)
      ordered.current.scrollTop = ordered.current.scrollHeight;
  }, [picks.length]);
  const words = query.toLowerCase().trim().split(/\s+/);
  const exact = busStops.find(
    (stop) => stop.code.toLowerCase() === query.trim().toLowerCase(),
  );
  const results = query.trim()
    ? (exact ? [exact] : busStops).filter((stop) => {
        const text = (stop.name + " " + stop.code).toLowerCase();
        return !picks.includes(stop) && words.every((w) => text.includes(w));
      })
    : busiestStops.filter((stop) => !picks.includes(stop));
  const line = customLine(picks, legSeconds);
  const draft = line && {
    ...line,
    path,
    name: name.trim() || line.name,
    headway,
    terminal: g.assets.terminals.includes(line.id),
    priority: g.assets.priority.includes(line.id),
  };
  const duplicate = draft && hasLine(draft);
  const q =
    draft && !duplicate ? quote({ ...g, lines: [...g.lines, draft] }) : null;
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
      <div className="fieldrow">
        <b>
          Stops · {picks.length}/{maxStops}
        </b>
        {!!picks.length && (
          <button className="plain" onClick={() => setPicks([])}>
            Clear stops
          </button>
        )}
      </div>
      <ol ref={ordered} aria-label="Stops in order" aria-live="polite">
        {picks.map((stop, i) => (
          <li className="pick" key={stop.code}>
            <span className="stop-number">{i + 1}</span>
            <span>{stop.name}</span>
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
      {picks.length < maxStops && (
        <>
          <label className="search-stop">
            Search GO bus stops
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
          {!query.trim() && !draft && (
            <p>
              Tap stops on the map or search {busStops.length} locations. Pick 2
              to {maxStops} stops in order.
            </p>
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
                <div className="eyebrow">Busy GO stops</div>
              )}
              {results.slice(0, 6).map((stop) => (
                <button
                  key={stop.code}
                  aria-label={"Add stop " + stop.name + " " + stop.code}
                  onClick={() => choose(stop)}
                >
                  <Plus size={16} aria-hidden />
                  <span>{stop.name}</span>
                  <small>{stop.code}</small>
                </button>
              ))}
            </div>
          )}
        </>
      )}
      {!draft && (
        <p>Start with your own budget or ask council to help buy a bus.</p>
      )}
      {duplicate && (
        <p role="status" className="warning">
          Your plan already connects these endpoints. Choose a different start
          or end stop.
        </p>
      )}
      {draft && q && row && (
        <>
          <div className="fieldrow">
            <label htmlFor="line-frequency">Frequency</label>
            <select
              id="line-frequency"
              value={headway}
              onChange={(e) => setHeadway(Number(e.target.value))}
            >
              {[60, 30, 15].map((n) => (
                <option key={n} value={n}>
                  Every {n} min
                </option>
              ))}
            </select>
          </div>
          <p role="status">
            {pending
              ? "Finding a road route…"
              : path
                ? "Road route ready"
                : "Road routing unavailable. Stops will be linked directly."}
          </p>
          <div className="line-forecast">
            <div className="eyebrow">Line forecast</div>
            <strong>
              {runningTime(draft)} min each way · {row.fleet.total} coaches
            </strong>
            <div className="fieldrow">
              New rides / year <b>{annual(row.net).toLocaleString()}</b>
            </div>
            <div className="fieldrow">
              Service / year{" "}
              <Money
                amount={row.service.total}
                caption="Annual operations"
                items={["busHour"]}
                detail={
                  row.service.hours.toFixed(1) + " service hours × hourly cost."
                }
              />
            </div>
            <p>
              {hasFlow(picks)
                ? "Based on regional commuting flows."
                : "Estimated from nearby residents and stop activity."}{" "}
              {(annual(row.net) / row.service.hours).toFixed(1)} new rides per
              service hour.
            </p>
            <div className="eyebrow">Whole plan before applying</div>
            <div className="fieldrow">
              Capital needed{" "}
              <Money
                amount={q.capital.total}
                caption="Planned capital"
                items={["coach", "double"]}
                detail="All new vehicles and upgrades, after using owned vehicles and any existing council credit."
              />
            </div>
            <div className="fieldrow">
              Operating balance{" "}
              <Money
                amount={q.balance}
                caption="Planned balance"
                detail="Grants and fares less annual service for the full network."
              />
            </div>
            {q.capital.total > g.capital && (
              <p className="warning">
                Over budget before funding. Reduce costs or secure a grant
                before running.
              </p>
            )}
          </div>
          <button
            className="secondary wide"
            disabled={pending}
            onClick={() => add(draft)}
          >
            Add to plan
          </button>
          {g.council ? (
            <p>
              Year {g.year} application used for {g.council.name}. You can apply
              again next year.
            </p>
          ) : g.lastHeadways[draft.id] ? (
            <p>Council supports new lines only.</p>
          ) : (
            <CouncilRequest
              draft
              disabled={pending}
              apply={() => add(draft, true)}
            />
          )}
        </>
      )}
    </div>
  );
}
