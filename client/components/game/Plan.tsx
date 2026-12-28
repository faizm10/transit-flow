"use client";
import { useMemo, useState, useRef, useEffect } from "react";
import { Button } from "@astryxdesign/core/Button";
import {
  begin,
  buildRail,
  canBuildRail,
  quote,
  railShare,
  requestCouncil,
  town,
  totalRiders,
  type Career,
} from "@/lib/game/career";
import {
  isCustom,
  marketId,
  maxStops,
  opportunities,
  palette,
  rail,
} from "@/lib/game/lines";
import {
  annual,
  runningTime,
  serviceCost,
  trainPrice,
  type Service,
} from "@/lib/game/economy";
import { costs } from "@/lib/game/costs";
import type { GapEndpoint } from "@/lib/networkGaps";
import data from "../../public/gotransit/derived/network_gaps.json";
import { CouncilRequest, LineBuilder } from "./LineBuilder";
import { needZones } from "@/lib/game/need";
import { NeedGuide } from "./NeedGuide";
import { Tutorial } from "./Tutorial";
import Network from "./Network";
import { useDraftPath } from "./useDraftPath";
import { Money, currency } from "./Money";
export type GameProps = { game: Career; update: (g: Career) => void };
export function Plan({ game: g, update }: GameProps) {
  const [tab, setTab] = useState<"routes" | "build" | "rail">("routes");
  const [showNeed, setShowNeed] = useState(!g.lines.length);
  const zones = useMemo(
    () => needZones(g.network, g.lines),
    [g.network, g.lines],
  );
  const needVisible = showNeed && tab !== "rail";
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
  const { pending, path } = useDraftPath(picks, tab === "build");
  const hasLine = (s: Service) =>
    g.lines.some((l) => marketId(l.stops) === marketId(s.stops));
  function select(stop: GapEndpoint) {
    if (picks.includes(stop)) setPicks(picks.filter((s) => s !== stop));
    else if (picks.length < maxStops) setPicks([...picks, stop]);
  }
  function chooseZone(stop: GapEndpoint) {
    setPreview(undefined);
    setTab("build");
    if (!picks.includes(stop) && picks.length < maxStops)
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
  function add(s: Service, submit = false) {
    if (hasLine(s)) return;
    const line = {
      ...s,
      terminal: g.assets.terminals.includes(s.id),
      priority: g.assets.priority.includes(s.id),
    };
    const planned = { ...g, lines: [...g.lines, line] };
    update(submit ? requestCouncil(planned, line.id) : planned);
    setName("");
    setHeadway(60);
    added.current = true;
    setShowNeed(false);
    setTab("routes");
    setOpen(s.id);
    setPicks([]);
    setPreview(undefined);
  }
  const over = q.capital.total > g.capital;
  const request = town(g);
  const active = preview ?? g.lines.find((l) => l.id === open);
  return (
    <>
      <Network
        lines={g.lines}
        preview={tab === "rail" ? rail : tab === "build" ? undefined : active}
        drawing={tab === "build"}
        picks={tab === "build" ? picks : []}
        zones={needVisible ? zones : undefined}
        onStop={tab === "build" ? select : needVisible ? chooseZone : undefined}
        path={path}
      />
      {tab !== "rail" && (
        <div className="need-key">
          <button
            aria-pressed={showNeed}
            onClick={() => setShowNeed(!showNeed)}
          >
            <span aria-hidden>{showNeed ? "✓" : "+"}</span> Transit need
          </button>
          {showNeed && (
            <div>
              <i className="level Lower" />
              Low
              <i className="level Medium" />
              Med
              <i className="level High" />
              High
            </div>
          )}
        </div>
      )}
      <section className="desk">
        <div className="scroll" ref={panel}>
          <div className="eyebrow">
            Year {g.year} / Plan ·{" "}
            {g.network === "go" ? "Expand GO" : "From scratch"}
          </div>
          <h1>{tab === "build" ? "Create a line" : "Plan your service"}</h1>
          {tab === "routes" && !open && <Tutorial game={g} update={update} />}
          {g.strikes > 0 && (
            <p className="warning" role="alert">
              {g.strikes === 1
                ? "Deficit warning. A second shortfall forces cuts."
                : "Forced cuts applied. Another deficit will close the office."}
            </p>
          )}
          <div className="tabs">
            <button
              aria-pressed={tab === "routes"}
              onClick={() => setTab("routes")}
            >
              My network
            </button>
            <button
              className="create-line"
              aria-label="Create line"
              aria-pressed={tab === "build"}
              onClick={() => setTab("build")}
            >
              + Create line
            </button>
            <button
              aria-pressed={tab === "rail"}
              onClick={() => setTab("rail")}
            >
              Rail
            </button>
          </div>
          {tab === "routes" && needVisible && (
            <NeedGuide zones={zones} choose={chooseZone} />
          )}
          {tab === "routes" && (
            <>
              {g.lines.length > 0 && (
                <details className="extras">
                  <summary>Adjust fares</summary>
                  <div className="fieldrow">
                    <label>
                      Fare per ride{" "}
                      <select
                        value={g.fare}
                        onChange={(e) =>
                          update({ ...g, fare: Number(e.target.value) })
                        }
                      >
                        {[5, costs.fare.value, 10].map((n) => (
                          <option key={n} value={n}>
                            {currency(n)}
                          </option>
                        ))}
                      </select>
                    </label>
                    <Money
                      amount={g.fare}
                      caption="Fare"
                      items={["fare"]}
                      detail="Choose a model fare. Higher fares reduce demand."
                    />
                  </div>
                </details>
              )}
              {q.rows.map(({ line: s, service, fleet, net }, i) => (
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
                    <i style={{ background: palette[i % palette.length] }} />
                    {s.name} · {s.headway} min
                  </summary>
                  {g.council?.id === s.id && (
                    <div className="request" role="status">
                      <strong>
                        {g.council.grant
                          ? "Council approved"
                          : "Council declined"}
                      </strong>
                      {g.council.grant ? (
                        q.councilGrant ? (
                          <div>
                            <Money
                              caption="Council contribution"
                              items={["coach"]}
                              amount={q.councilGrant}
                              detail="Applied to new buses for this line. Removing it cancels the credit."
                            />{" "}
                            deducted from fleet costs.
                          </div>
                        ) : (
                          <p>No new buses needed. The grant is unused.</p>
                        )
                      ) : (
                        <p>
                          {g.council.reason} You can fund the line yourself or
                          remove it.
                        </p>
                      )}
                    </div>
                  )}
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
                  {s.vehicle !== "rail" && (
                    <>
                      <div className="fieldrow">
                        <label>
                          Frequency
                          <select
                            value={s.headway}
                            onChange={(e) =>
                              change(s, { headway: Number(e.target.value) })
                            }
                          >
                            {[60, 30, 15].map((n) => (
                              <option key={n} value={n}>
                                Every {n} min
                              </option>
                            ))}
                          </select>
                        </label>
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
                      New rides / year
                      <strong>{annual(net).toLocaleString()}</strong>
                    </div>
                    <div className="fieldrow">
                      Service / year
                      <Money
                        amount={service.total}
                        caption="Annual service"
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
                  {isCustom(s) && !g.council && !g.lastHeadways[s.id] && (
                    <CouncilRequest
                      apply={() => update(requestCouncil(g, s.id))}
                    />
                  )}
                  {s.vehicle !== "rail" && (
                    <button
                      className="plain"
                      onClick={() =>
                        update({ ...g, lines: g.lines.filter((l) => l !== s) })
                      }
                    >
                      Remove route
                    </button>
                  )}
                </details>
              ))}
              {!!g.lines.length && (
                <details className="extras">
                  <summary>Annual budget breakdown</summary>
                  <div className="fieldrow">
                    New rides<strong>{q.net.toLocaleString()}</strong>
                  </div>
                  <div className="fieldrow">
                    <span>Service / year</span>
                    <Money
                      caption="Yearly service"
                      amount={q.expenses}
                      items={[
                        "busHour",
                        "toll",
                        ...(q.railGrant
                          ? ["trainHour" as const, "track" as const]
                          : []),
                      ]}
                      detail={q.rows
                        .map(
                          (r) => r.line.name + " " + currency(r.service.total),
                        )
                        .join(" · ")}
                    />
                  </div>
                  <div className="fieldrow">
                    <span>Fare income / year</span>
                    <Money
                      amount={q.revenue}
                      caption="Forecast fares"
                      items={["fare"]}
                      detail={
                        q.net.toLocaleString() +
                        " incremental trips × " +
                        currency(g.fare)
                      }
                    />
                  </div>
                </details>
              )}
              {g.council && !g.lines.some((s) => s.id === g.council?.id) && (
                <p className="request">
                  Year {g.year} application used for {g.council.name}. No
                  council credit applies to this plan.
                </p>
              )}
              <details className="suggestions" open={!g.lines.length}>
                <summary>Suggested routes</summary>
                <p className="request">
                  Optional town request · {request.name}{" "}
                  {hasLine(request) ? "✓" : "for +4 approval"}
                </p>
                {opportunities.map((s, i) => (
                  <div
                    key={s.id}
                    className="opportunity"
                    onMouseEnter={() => setPreview(s)}
                    onMouseLeave={() => setPreview(undefined)}
                  >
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
                        caption="Estimated annual operating cost"
                        items={["busHour"]}
                        detail={
                          serviceCost(s).hours.toFixed(1) +
                          " service hours × hourly cost"
                        }
                      />{" "}
                      / year
                    </div>
                  </div>
                ))}
              </details>
            </>
          )}
          {tab === "build" && (
            <LineBuilder
              game={g}
              picks={picks}
              setPicks={setPicks}
              select={select}
              pending={pending}
              path={path}
              hasLine={hasLine}
              add={add}
              name={name}
              setName={setName}
              headway={headway}
              setHeadway={setHeadway}
            />
          )}
          {tab === "rail" && (
            <>
              <h2>{rail.name}</h2>
              <p>
                Hourly service on the Metrolinx-owned Barrie corridor.
                Freight-owned Milton tracks are unavailable in this scenario.
              </p>
              <p>
                <a
                  href="https://assets.metrolinx.com/image/upload/v1663237108/Documents/Metrolinx/BRCE-Final-EPR.pdf"
                  target="_blank"
                  rel="noreferrer"
                >
                  Track ownership ↗
                </a>
              </p>
              {g.opening ? (
                <strong>
                  {g.year >= g.opening
                    ? "Rail service in operation"
                    : "Under construction · Opens in year " + g.opening}
                </strong>
              ) : (
                <>
                  <p>
                    Available from year 4 with 350,000 cumulative new rides, 68%
                    approval and enough capital. You have{" "}
                    {totalRiders(g).toLocaleString()} rides and {g.approval}%
                    approval.
                  </p>
                  <div className="cost-note">
                    Three trainsets ·{" "}
                    <Money
                      amount={trainPrice * 3}
                      items={["locomotive", "coachRail"]}
                      caption="Fleet"
                      detail="Three locomotives and 36 bi-level cars."
                    />{" "}
                    total. A simulated regional partner pays 80% of fleet and
                    annual costs.
                  </div>
                  <div className="cost-note">
                    Your share ·{" "}
                    <Money
                      caption="Rail capital"
                      amount={railShare}
                      items={["locomotive", "coachRail"]}
                      detail="20% of three 12-car trainsets."
                    />{" "}
                    now and{" "}
                    <Money
                      caption="Annual rail operations"
                      amount={Math.round(serviceCost(rail).total * 0.2)}
                      items={["trainHour", "track"]}
                      detail="20% after the regional match."
                    />{" "}
                    each year from year {g.year + 3}.
                  </div>
                  <p>
                    Funding commits capital immediately. Open rail by year 10 to
                    earn 22 points per year of service.
                  </p>
                  <button
                    className="primary"
                    disabled={!canBuildRail(g)}
                    onClick={() => update(buildRail(g))}
                  >
                    Fund three-year rail project
                  </button>
                </>
              )}
            </>
          )}
        </div>
        {tab !== "build" && (
          <footer>
            {g.lines.length > 0 && (
              <>
                <div className="fieldrow">
                  <strong>
                    {q.councilGrant ? "Upfront after grant" : "Upfront cost"}
                  </strong>
                  <Money
                    amount={q.capital.total}
                    caption="One-time purchases"
                    items={[
                      "coach",
                      "double",
                      ...(q.capital.upgrades
                        ? ["terminal" as const, "priority" as const]
                        : []),
                    ]}
                    detail={
                      purchased.coach +
                      " coaches and " +
                      purchased.double +
                      " double-deckers after reusing owned vehicles. Upgrades total " +
                      currency(q.capital.upgrades) +
                      "." +
                      (q.councilGrant
                        ? " Council covers " +
                          currency(q.councilGrant) +
                          " of the fleet cost."
                        : "")
                    }
                  />
                </div>
                <div
                  className={q.balance < 0 ? "fieldrow warning" : "fieldrow"}
                >
                  <span>
                    {q.balance < 0
                      ? "Yearly shortfall"
                      : "Left after service / year"}
                  </span>
                  <Money
                    amount={q.balance}
                    caption="Forecast operating balance"
                    detail={
                      "Grant " +
                      currency(g.operating) +
                      " + regional match " +
                      currency(q.railGrant) +
                      " + fares " +
                      currency(q.revenue) +
                      " − service " +
                      currency(q.expenses)
                    }
                  />
                </div>
              </>
            )}
            {over ? (
              <p role="alert" className="warning">
                Over capital budget. Reduce frequency or remove an upgrade.
              </p>
            ) : (
              q.balance < 0 && (
                <p className="warning">
                  Try fewer buses per hour to lower costs.
                </p>
              )
            )}
            <Button
              width="100%"
              label="Run weekday"
              variant="primary"
              isDisabled={over || !g.lines.length}
              onClick={() => update(begin(g))}
            />
          </footer>
        )}
      </section>
    </>
  );
}
