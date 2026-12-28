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
import {
  fleetNeeded,
  runningTime,
  serviceCost,
  type Service,
} from "@/lib/game/economy";
import { costs } from "@/lib/game/costs";
import type { GapEndpoint } from "@/lib/networkGaps";
import data from "../../public/gotransit/derived/network_gaps.json";
import { place, placed, trainStations } from "@/lib/game/places";
import { Frequency } from "./Frequency";
import { LineBuilder } from "./LineBuilder";
import { GoLineList } from "./GoLineList";
import { nameSome } from "./nameSome";
import {
  changed,
  detour,
  editGoLine,
  goService,
  insertStop,
  maxGoStops,
} from "@/lib/game/goLines";
import { displayZones, needZones, type Metric } from "@/lib/game/need";
import { NeedGuide } from "./NeedGuide";
import { TtcRivals } from "./TtcRivals";
import { Tutorial } from "./Tutorial";
import Network from "./Network";
import { useDraftPath } from "./useDraftPath";
import { Money, currency } from "./Money";
const noPicks: GapEndpoint[] = [];
export type GameProps = { game: Career; update: (g: Career) => void };
export function Plan({ game: g, update }: GameProps) {
  const [tab, setTab] = useState<Tool>("routes");
  const [metric, setMetric] = useState<Metric>(g.lines.length ? "Off" : "Need");
  const zones = useMemo(
    () => needZones(g.network, g.lines, g.ttc),
    [g.network, g.lines, g.ttc],
  );
  const layer = useMemo(() => displayZones(zones, metric), [zones, metric]);
  const train = tab === "rail";
  const drawing = tab === "build" || train;
  const [snap, setSnap] = useState(false);
  // Bus and Train can start a new line or change one of GO's.
  const [source, setSource] = useState<"new" | "go">("new");
  const [edit, setEdit] = useState<{
    route: string;
    stops: GapEndpoint[];
    headway: number;
  } | null>(null);
  const choosing = drawing && source === "go";
  const editing =
    choosing && edit && (goService(edit.route).vehicle === "rail") === train
      ? edit
      : null;
  const placing = drawing && (!choosing || !!editing);
  const available = useMemo(() => {
    if (!drawing) return busStops;
    const existing = train ? trainStations : busStops;
    const mine = g.lines.flatMap((l) => l.stops.filter(placed));
    return Array.from(
      new Map([...mine, ...existing].map((s) => [s.code, s])).values(),
    );
  }, [drawing, train, g.lines]);
  const [drafted, setDrafted] = useState<GapEndpoint[]>([]);
  const picks = editing ? editing.stops : drafted;
  const setPicks = (stops: GapEndpoint[]) =>
    editing ? setEdit({ ...editing, stops }) : setDrafted(stops);
  const limit = editing ? maxGoStops : maxStops;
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
  const { purchased, building } = q.capital;
  // Only the part of an edited bus line that leaves GO's route needs roads.
  const road = useMemo(() => {
    if (!edit) return [];
    const part = detour(edit.route, edit.stops);
    return part ? edit.stops.slice(part.from, part.to + 1) : [];
  }, [edit]);
  const { pending, path, legSeconds } = useDraftPath(
    editing ? (road.length <= 25 ? road : []) : picks,
    tab === "build",
  );
  const saved = editing && g.lines.find((l) => l.go === editing.route);
  const vehicle = saved?.vehicle;
  const revised = useMemo(() => {
    const line =
      editing &&
      editGoLine(editing.route, editing.stops, editing.headway, {
        path,
        legSeconds,
      });
    return line && { ...line, vehicle: vehicle ?? line.vehicle };
  }, [editing, path, legSeconds, vehicle]);
  const hasLine = (s: Service) =>
    g.lines.some((l) => serviceKey(l) === serviceKey(s));
  function select(stop: GapEndpoint) {
    if (picks.some((s) => s.code === stop.code))
      setPicks(picks.filter((s) => s.code !== stop.code));
    else if (picks.length < limit) append(stop);
  }
  function append(stop: GapEndpoint) {
    setPicks(editing ? insertStop(picks, stop) : [...picks, stop]);
  }
  function drop(lat: number, lon: number) {
    const prefix = train ? "Station " : "Stop ";
    const names = new Set([...picks, ...available].map((p) => p.name));
    let number = picks.length + 1;
    while (names.has(prefix + number)) number++;
    const point = place(lat, lon, prefix + number);
    if (picks.length >= limit || picks.some((s) => s.code === point.code))
      return;
    append(available.find((s) => s.code === point.code) ?? point);
  }
  function chooseZone(stop: GapEndpoint) {
    setPreview(undefined);
    setTab("build");
    setSource("new");
    if (!drafted.some((s) => s.code === stop.code) && drafted.length < maxStops)
      setDrafted([...drafted, stop]);
  }
  function openGoLine(route: string) {
    const { stops, headway, vehicle } =
      g.lines.find((l) => l.go === route) ?? goService(route);
    setPreview(undefined);
    setEdit({ route, stops, headway });
    setSource("go");
    setSnap(true);
    setTab(vehicle === "rail" ? "rail" : "build");
    if (panel.current) panel.current.scrollTop = 0;
  }
  function saveGoLine(s: Service) {
    const others = g.lines.filter((l) => l.id !== s.id);
    const lines = !changed(s)
      ? others
      : saved
        ? g.lines.map((l) => (l.id === s.id ? s : l))
        : [...others, s];
    update({ ...g, lines });
    added.current = lines.includes(s);
    setEdit(null);
    setSource("new");
    setMetric("Off");
    setTab("routes");
    setOpen(s.id);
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
    setDrafted([]);
    setPreview(undefined);
  }
  const over = q.capital.total > g.capital;

  const active = preview ?? g.lines.find((l) => l.id === open);
  return (
    <>
      <Network
        lines={g.lines}
        preview={tab === "routes" ? active : choosing ? preview : undefined}
        drawing={placing}
        available={available}
        onPlace={placing && !snap ? drop : undefined}
        picks={placing ? picks : noPicks}
        zones={metric === "Off" ? undefined : layer}
        metric={metric}
        onStop={
          placing
            ? select
            : metric !== "Off" && !choosing
              ? chooseZone
              : undefined
        }
        path={editing ? revised?.path : path}
      />
      <MapTools
        metric={metric}
        setMetric={setMetric}
        existing={g.network === "go"}
        ttc={g.ttc}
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
            {g.ttc && " · TTC"}
          </div>
          <div className="desk-title">
            <h1>
              {editing
                ? goService(editing.route).name
                : choosing
                  ? train
                    ? "Edit a GO train line"
                    : "Edit a GO bus line"
                  : {
                      routes: "My lines",
                      build: "New bus line",
                      rail: "New train line",
                      budget: "Budget",
                      stats: "Statistics",
                    }[tab]}
            </h1>
            {tab === "routes" && (
              <button
                className="add"
                onClick={() => {
                  setSource("new");
                  setTab("build");
                }}
              >
                <Plus size={15} />
                New line
              </button>
            )}
            {editing && (
              <button className="add" onClick={() => setEdit(null)}>
                All GO lines
              </button>
            )}
          </div>
          {tab === "routes" && !open && <Tutorial game={g} update={update} />}
          {tab === "budget" && <Budget game={g} update={update} />}
          {tab === "stats" && <Stats game={g} />}
          {tab === "routes" && (
            <>
              <NeedGuide zones={zones} choose={chooseZone} ttc={g.ttc} />
              {q.rows.map(
                ({ line: s, service, fleet, net, rivals, ttc }, i) => (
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
                    {s.go && (
                      <>
                        <p>
                          GO runs this about every {goService(s.go).headway} min
                          with {fleetNeeded(goService(s.go)).total}{" "}
                          {s.vehicle === "rail" ? "trains" : "coaches"}. You pay
                          for anything beyond that.
                        </p>
                        <button
                          className="secondary wide"
                          onClick={() => openGoLine(s.go!)}
                        >
                          Edit stops
                        </button>
                      </>
                    )}
                    {s.vehicle === "rail" ? (
                      <p>
                        Train · {fleet.scheduled} active + {fleet.spares} spare
                        · up to 2,400 riders each. See Budget for daily rental.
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
                      </>
                    )}
                    <div className="line-forecast">
                      <div className="fieldrow">
                        {s.go ? "Extra rides today" : "New rides today"}
                        <strong>{net.toLocaleString()}</strong>
                      </div>
                      {!!rivals.length && (
                        <p>
                          Shares riders with {nameSome(rivals)}. Riders split
                          between nearby lines.
                        </p>
                      )}
                      {ttc && <TtcRivals {...ttc} />}
                      <div className="fieldrow">
                        {s.go ? "Added service today" : "Service today"}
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
                              : ["busHour"]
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
                      {s.go ? "Restore GO service" : "Remove route"}
                    </button>
                  </details>
                ),
              )}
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
          {drawing && g.network === "go" && !editing && (
            <div className="tabs" role="group" aria-label="Line type">
              <button
                aria-pressed={!choosing}
                onClick={() => {
                  setPreview(undefined);
                  setSource("new");
                }}
              >
                New line
              </button>
              <button aria-pressed={choosing} onClick={() => setSource("go")}>
                Edit GO line
              </button>
            </div>
          )}
          {choosing && !editing && (
            <GoLineList
              key={tab}
              train={train}
              lines={g.lines}
              open={openGoLine}
              preview={setPreview}
            />
          )}
          {placing && (
            <LineBuilder
              key={editing?.route ?? "new"}
              revised={editing && revised}
              saveGoLine={saveGoLine}
              limit={limit}
              editing={editing?.route}
              reset={() => {
                if (!editing) return;
                const { stops, headway } = goService(editing.route);
                setEdit({ route: editing.route, stops, headway });
              }}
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
              headway={editing ? editing.headway : headway}
              setHeadway={(minutes) =>
                editing
                  ? setEdit({ ...editing, headway: minutes })
                  : setHeadway(minutes)
              }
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
                    caption="One-time purchases"
                    items={
                      building.total
                        ? ["coach", "double", "station", "newTrack"]
                        : ["coach", "double"]
                    }
                    detail={
                      purchased.coach +
                      " coaches and " +
                      purchased.double +
                      " double-deckers." +
                      (building.total
                        ? " " +
                          building.newStations +
                          " new stations and " +
                          building.km.toFixed(1) +
                          " km of track."
                        : "")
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
                {building.total
                  ? "Not enough cash to build this train line. Remove it, or run bus lines to save up."
                  : "Purchases exceed available cash. Increase minutes between departures or remove a line."}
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
