"use client";
import { useMemo, useState, useRef, useEffect } from "react";
import { Advance } from "./Advance";
import { Plus } from "lucide-react";
import { Budget, Tools, Stats, type Tool } from "./Office";
import MapTools from "./MapTools";
import { quote, type Career } from "@/lib/game/career";
import {
  maxStops,
  serviceKey,
  busStops,
  opportunities,
  palette,
} from "@/lib/game/lines";
import { runningTime, serviceCost, type Service } from "@/lib/game/economy";
import { costs } from "@/lib/game/costs";
import type { GapEndpoint } from "@/lib/networkGaps";
import data from "../../public/gotransit/derived/network_gaps.json";
import { place, placed, trainStations } from "@/lib/game/places";
import { Frequency } from "./Frequency";
import { LineBuilder } from "./LineBuilder";
import { displayZones, needZones, type Metric } from "@/lib/game/need";
import { NeedGuide } from "./NeedGuide";
import { Tutorial } from "./Tutorial";
import Network from "./Network";
import { useDraftPath } from "./useDraftPath";
import { Money, currency } from "./Money";
export type GameProps = { game: Career; update: (g: Career) => void };
export function Plan({ game: g, update }: GameProps) {
  const [tab, setTab] = useState<Tool>("routes");
  const [metric, setMetric] = useState<Metric>(g.lines.length ? "Off" : "Need");
  const zones = useMemo(
    () => needZones(g.network, g.lines),
    [g.network, g.lines],
  );
  const layer = useMemo(() => displayZones(zones, metric), [zones, metric]);
  const train = tab === "rail";
  const drawing = tab === "build" || train;
  const [snap, setSnap] = useState(false);
  const available = useMemo(() => {
    if (!drawing) return busStops;
    const existing = train ? trainStations : busStops;
    const mine = g.lines.flatMap((l) => l.stops.filter(placed));
    return Array.from(
      new Map([...mine, ...existing].map((s) => [s.code, s])).values(),
    );
  }, [drawing, train, g.lines]);
  const [picks, setPicks] = useState<GapEndpoint[]>([]);
  const [name, setName] = useState("");
  const [headway, setHeadway] = useState(60);
  const [preview, setPreview] = useState<Service | undefined>();
  const [open, setOpen] = useState("");
  const panel = useRef<HTMLDivElement>(null);
  const added = useRef(false);
  useEffect(() => {
    if (!panel.current) return;
    if (added.current) {
      const summary = panel.current.querySelector<HTMLElement>(
        "details.line[open] > summary",
      );
      summary?.focus({ preventScroll: true });
      summary?.scrollIntoView({ block: "start" });
      added.current = false;
    } else {
      panel.current.scrollTop = 0;
    }
  }, [tab, g.lines.length]);
  const q = quote(g);
  const purchased = q.capital.purchased;
  const { pending, path, legSeconds } = useDraftPath(picks, tab === "build");
  const hasLine = (s: Service) =>
    g.lines.some((l) => serviceKey(l) === serviceKey(s));
  function select(stop: GapEndpoint) {
    if (picks.some((s) => s.code === stop.code))
      setPicks(picks.filter((s) => s.code !== stop.code));
    else if (picks.length < maxStops) setPicks([...picks, stop]);
  }
  function drop(lat: number, lon: number) {
    const prefix = train ? "Station " : "Stop ";
    const names = new Set([...picks, ...available].map((p) => p.name));
    let number = picks.length + 1;
    while (names.has(prefix + number)) number++;
    const point = place(lat, lon, prefix + number);
    if (picks.length >= maxStops || picks.some((s) => s.code === point.code))
      return;
    setPicks([...picks, available.find((s) => s.code === point.code) ?? point]);
  }
  function chooseZone(stop: GapEndpoint) {
    setPreview(undefined);
    setTab("build");
    if (!picks.some((s) => s.code === stop.code) && picks.length < maxStops)
      setPicks([...picks, stop]);
  }
  function change(s: Service, edits: Partial<Service>) {
    update({
      ...g,
      lines: g.lines.map((line) =>
        line.id === s.id ? { ...s, ...edits } : line,
      ),
    });
  }
  function add(s: Service) {
    if (hasLine(s)) return;
    const line = {
      ...s,
      terminal: g.assets.terminals.includes(s.id),
      priority: g.assets.priority.includes(s.id),
    };
    const planned = { ...g, lines: [...g.lines, line] };
    update(planned);
    setName("");
    setHeadway(60);
    added.current = true;
    setMetric("Off");
    setTab("routes");
    setOpen(s.id);
    setPicks([]);
    setPreview(undefined);
  }
  const over = q.capital.total > g.capital;

  const active = preview ?? g.lines.find((l) => l.id === open);
  return (
    <>
      <Network
        lines={g.lines}
        preview={tab === "routes" ? active : undefined}
        drawing={drawing}
        available={available}
        onPlace={drawing && !snap ? drop : undefined}
        picks={drawing ? picks : []}
        zones={metric === "Off" ? undefined : layer}
        metric={metric}
        onStop={drawing ? select : metric !== "Off" ? chooseZone : undefined}
        path={path}
      />
      <MapTools
        metric={metric}
        setMetric={setMetric}
        existing={g.network === "go"}
      />
      <section className="desk">
        <Tools
          tab={tab}
          select={(t) => {
            setPreview(undefined);
            setTab(t);
          }}
        />
        <div className="scroll" ref={panel}>
          <div className="eyebrow">
            Day {g.day} / Plan ·{" "}
            {g.network === "go" ? "Expand GO" : "From scratch"}
          </div>
          <div className="desk-title">
            <h1>
              {
                {
                  routes: "My lines",
                  build: "New bus line",
                  rail: "New train line",
                  budget: "Budget",
                  stats: "Statistics",
                }[tab]
              }
            </h1>
            {tab === "routes" && (
              <button className="add" onClick={() => setTab("build")}>
                <Plus size={15} />
                New line
              </button>
            )}
          </div>
          {tab === "routes" && !open && <Tutorial game={g} update={update} />}
          {tab === "budget" && <Budget game={g} update={update} />}
          {tab === "stats" && <Stats game={g} />}
          {tab === "routes" && (
            <>
              <NeedGuide zones={zones} choose={chooseZone} />
              {q.rows.map(({ line: s, service, fleet, net, rivals }, i) => (
                <details
                  className="line"
                  key={s.id}
                  open={open === s.id}
                  onToggle={(e) => {
                    if (e.target !== e.currentTarget) return;
                    if (e.currentTarget.open) setOpen(s.id);
                    else if (open === s.id) setOpen("");
                  }}
                >
                  <summary>
                    <i style={{ background: palette[i % palette.length] }}>
                      {i + 1}
                    </i>
                    <span>
                      {s.name} · {s.headway} min
                    </span>
                  </summary>
                  {open === s.id && <Tutorial game={g} update={update} />}
                  <details className="extras">
                    <summary>
                      {s.stops.length} stops · {runningTime(s)} min each way
                    </summary>
                    <ol>
                      {s.stops.map((stop) => (
                        <li key={stop.code}>{stop.name}</li>
                      ))}
                    </ol>
                  </details>
                  <Frequency
                    value={s.headway}
                    change={(headway) => change(s, { headway })}
                  />
                  {s.vehicle === "rail" ? (
                    <p>
                      Train · {fleet.scheduled} active + {fleet.spares} spare ·
                      up to 2,400 riders each. See Budget for daily rental.
                    </p>
                  ) : (
                    <>
                      <div className="fieldrow">
                        <label>
                          Vehicle
                          <select
                            value={s.vehicle}
                            onChange={(e) =>
                              change(s, {
                                vehicle: e.target.value as Service["vehicle"],
                              })
                            }
                          >
                            <option value="coach">Coach · 55</option>
                            <option value="double">Double-decker · 81</option>
                          </select>
                        </label>
                      </div>
                      <div className="fieldrow">
                        <span>
                          {fleet.scheduled} active + {fleet.spares} spare
                        </span>
                        <div>
                          <Money
                            caption="Unit price"
                            amount={costs[s.vehicle].value}
                            items={[s.vehicle]}
                          />{" "}
                          each
                        </div>
                      </div>
                      <details className="extras">
                        <summary>Upgrades and tolls</summary>
                        {(["priority", "terminal"] as const).map((k) => (
                          <div className="fieldrow" key={k}>
                            <label>
                              <input
                                type="checkbox"
                                checked={s[k]}
                                disabled={g.assets[
                                  k === "priority" ? "priority" : "terminals"
                                ].includes(s.id)}
                                onChange={(e) =>
                                  change(s, { [k]: e.target.checked })
                                }
                              />
                              {k === "terminal"
                                ? "Terminal · shorter turns"
                                : "Bus priority · 12% faster"}
                            </label>
                            <Money
                              amount={costs[k].value}
                              items={[k]}
                              caption="One-time upgrade"
                            />
                          </div>
                        ))}
                        <div className="fieldrow">
                          <label>
                            407 ETR km each way{" "}
                            <input
                              type="number"
                              min={0}
                              max={100}
                              value={s.tollKm}
                              onChange={(e) =>
                                change(s, {
                                  tollKm: Math.min(
                                    100,
                                    Math.max(0, Number(e.target.value)),
                                  ),
                                })
                              }
                            />
                          </label>
                          <div>
                            <Money
                              caption="Toll estimate"
                              items={["toll"]}
                              amount={costs.toll.value}
                            />
                            /km
                          </div>
                        </div>
                      </details>
                    </>
                  )}
                  <div className="line-forecast">
                    <div className="fieldrow">
                      New rides today
                      <strong>{net.toLocaleString()}</strong>
                    </div>
                    {!!rivals.length && (
                      <p>
                        Shares riders with {rivals.join(", ")}. Riders split
                        between nearby lines.
                      </p>
                    )}
                    <div className="fieldrow">
                      Service today
                      <Money
                        amount={service.total}
                        caption="Daily service excluding rentals"
                        detail={
                          service.hours.toFixed(1) +
                          " hours including layover and empty running. " +
                          currency(service.labour) +
                          " service + " +
                          currency(service.access) +
                          " access."
                        }
                        items={
                          s.vehicle === "rail"
                            ? ["trainHour", "track"]
                            : ["busHour", "toll"]
                        }
                      />
                    </div>
                  </div>
                  <button
                    className="plain"
                    onClick={() =>
                      update({ ...g, lines: g.lines.filter((l) => l !== s) })
                    }
                  >
                    Remove route
                  </button>
                </details>
              ))}
              <details className="suggestions" open={!g.lines.length}>
                <summary>Suggested routes</summary>
                {opportunities.map((s, i) => (
                  <div key={s.id} className="opportunity">
                    <div className="fieldrow">
                      <button
                        className="routeName"
                        onFocus={() => setPreview(s)}
                        onBlur={() => setPreview(undefined)}
                        onClick={() => setPreview(s)}
                      >
                        <small>{String(i + 1).padStart(2, "0")}</small>
                        {s.name}
                      </button>
                      <button
                        disabled={hasLine(s)}
                        className="add"
                        aria-label={"Add " + s.name}
                        onClick={() => add(s)}
                      >
                        {hasLine(s) ? "Added" : "+ Add"}
                      </button>
                    </div>
                    <p>{data.gaps[i].note}</p>
                    <div className="cost-note">
                      {s.minutes} min · Hourly ·{" "}
                      <Money
                        amount={serviceCost(s).total}
                        caption="Estimated daily operating cost"
                        items={["busHour"]}
                        detail={
                          serviceCost(s).hours.toFixed(1) +
                          " service hours × hourly cost"
                        }
                      />{" "}
                      / day
                    </div>
                  </div>
                ))}
              </details>
            </>
          )}
          {drawing && (
            <LineBuilder
              train={train}
              available={available}
              drop={drop}
              snap={snap}
              setSnap={setSnap}
              game={g}
              picks={picks}
              setPicks={setPicks}
              select={select}
              pending={pending}
              path={path}
              legSeconds={legSeconds}
              hasLine={hasLine}
              add={add}
              name={name}
              setName={setName}
              headway={headway}
              setHeadway={setHeadway}
            />
          )}
        </div>
        {!drawing && (
          <footer>
            {g.lines.length > 0 && (
              <>
                <div className="fieldrow">
                  One-time purchases
                  <Money
                    amount={q.capital.total}
                    caption="New buses and upgrades"
                    items={["coach", "double", "priority", "terminal"]}
                    detail={
                      purchased.coach +
                      " coaches and " +
                      purchased.double +
                      " double-deckers, plus " +
                      currency(q.capital.upgrades) +
                      " in upgrades."
                    }
                  />
                </div>
                <div
                  className={q.balance < 0 ? "fieldrow warning" : "fieldrow"}
                >
                  Forecast daily profit
                  <Money
                    amount={q.balance}
                    caption="Daily profit"
                    detail={
                      currency(q.revenue) +
                      " in fares less " +
                      currency(q.expenses) +
                      " for service and rentals. Purchases and incidents are separate."
                    }
                  />
                </div>
              </>
            )}
            {over && (
              <p role="alert" className="warning">
                Purchases exceed available cash. Increase minutes between
                departures or remove upgrades.
              </p>
            )}
            <Advance
              game={g}
              update={update}
              disabled={over || !g.lines.length}
            />
          </footer>
        )}
      </section>
    </>
  );
}
