import {
  BusFront,
  ChartNoAxesColumn,
  Route,
  TrainFront,
  Wallet,
} from "lucide-react";
import { quote, type Career } from "@/lib/game/career";
import { dateLabel } from "@/lib/game/calendar";
import { costs } from "@/lib/game/costs";
import { Money, currency } from "./Money";
import type { GameProps } from "./Plan";

const tools = [
  ["routes", "Lines", "My network", Route],
  ["build", "Bus", "Bus · Create a bus line", BusFront],
  ["rail", "Train", "Train · Create a train line", TrainFront],
  ["budget", "Budget", "Budget", Wallet],
  ["stats", "Stats", "Statistics", ChartNoAxesColumn],
] as const;
export type Tool = (typeof tools)[number][0];
export function Tools({
  tab,
  select,
}: {
  tab: Tool;
  select: (t: Tool) => void;
}) {
  return (
    <nav className="office-tools" aria-label="Planning tools">
      {tools.map(([id, label, title, Icon]) => (
        <button
          key={id}
          aria-label={title}
          aria-pressed={tab === id}
          onClick={() => select(id)}
          title={title}
        >
          <Icon size={18} aria-hidden />
          {label}
        </button>
      ))}
    </nav>
  );
}

export function Budget({ game: g, update }: GameProps) {
  const q = quote(g);
  const last = g.history.at(-1);
  const fares = [5, costs.fare.value, 10];
  const options = fares.map((fare) => quote({ ...g, fare }));
  const high = Math.max(1, ...options.map((o) => o.gross));
  const y = (n: number) => 105 - (90 * n) / high;
  return (
    <>
      <div className="ledger">
        <div>
          <b>Daily budget</b>
          <span>Yesterday</span>
          <span>Today</span>
        </div>
        <div>
          Fares
          <span>
            {last ? (
              <Money
                amount={last.revenue}
                caption="Previous fares"
                items={["fare"]}
              />
            ) : (
              "—"
            )}
          </span>
          <Money
            amount={q.revenue}
            caption="Forecast fares"
            items={["fare"]}
            detail={q.gross.toLocaleString() + " rides × " + currency(g.fare)}
          />
        </div>
        <div>
          Service
          <span>
            {last ? (
              <Money
                amount={-last.expenses + last.rental}
                caption="Prior service"
              />
            ) : (
              "—"
            )}
          </span>
          <Money
            amount={-q.expenses + q.capital.rental}
            caption="Daily service"
            items={[
              "busHour",
              ...(g.lines.some((s) => s.vehicle === "rail")
                ? ["trainHour" as const, "track" as const]
                : []),
            ]}
            detail={q.rows
              .map((r) => r.line.name + " " + currency(r.service.total))
              .join(" · ")}
          />
        </div>
        {(q.capital.rental > 0 || !!last?.rental) && (
          <div>
            Train rental
            <span>
              {last ? (
                <Money amount={-last.rental} caption="Previous rental" />
              ) : (
                "—"
              )}
            </span>
            <Money
              amount={-q.capital.rental}
              caption="Daily train rental"
              items={["coachRail", "locomotive"]}
              detail={
                q.capital.purchased.rail +
                " rented sets. Game estimate based on a locomotive and 12 cars spread over 30 years."
              }
            />
          </div>
        )}
        <div>
          Incidents
          <span>
            {last ? (
              <Money
                amount={-last.response}
                caption="Prior incidents"
                items={["spare", "response"]}
              />
            ) : (
              "—"
            )}
          </span>
          <span>—</span>
        </div>
        <div className="net">
          <b>Profit</b>
          <span>
            {last ? (
              <Money amount={last.balance} caption="Prior balance" />
            ) : (
              "—"
            )}
          </span>
          <Money
            amount={q.balance}
            caption="Forecast profit"
            detail="Fares less service and train rentals. Incident decisions are extra."
          />
        </div>
      </div>
      <h2>Fare per ride</h2>
      <div className="fare-choices">
        {fares.map((fare, i) => (
          <button
            key={fare}
            aria-pressed={g.fare === fare}
            onClick={() => update({ ...g, fare })}
          >
            {currency(fare)}
            <small>{options[i].gross.toLocaleString()} rides</small>
          </button>
        ))}
      </div>
      {g.lines.length ? (
        <>
          <svg
            className="fare-chart"
            viewBox="0 0 300 124"
            role="img"
            aria-label="Forecast daily rides for each fare"
          >
            {[15, 45, 75, 105].map((v) => (
              <path
                key={v}
                d={"M 14 " + v + " H 286"}
                stroke="var(--landing-border)"
              />
            ))}
            <polyline
              points={options
                .map((o, i) => 20 + i * 130 + "," + y(o.gross))
                .join(" ")}
              stroke="var(--plot)"
              strokeWidth="2.5"
              fill="none"
            />
            {options.map((o, i) => (
              <circle
                key={i}
                cx={20 + i * 130}
                cy={y(o.gross)}
                r={fares[i] === g.fare ? 6 : 4}
                stroke="var(--landing-bg)"
                strokeWidth={2}
                fill="var(--plot)"
              />
            ))}
          </svg>
          <p>
            Higher fares reduce projected rides. Select a fare to update the
            whole network.
          </p>
        </>
      ) : (
        <p>Add a line to see how fares affect demand.</p>
      )}
      <div className="fieldrow">
        Current fare
        <Money caption="Fare" amount={g.fare} items={["fare"]} />
      </div>
      <h2>One-time purchases</h2>
      <div className="fieldrow">
        New buses
        <Money
          caption="New buses"
          amount={q.capital.buses}
          items={["coach", "double"]}
        />
      </div>
      {q.capital.building.total > 0 && (
        <>
          <div className="fieldrow">
            New stations
            <Money
              caption="New stations"
              amount={q.capital.building.stationCost}
              items={["station"]}
              detail={
                q.capital.building.newStations +
                " to build. Existing GO stations need no payment."
              }
            />
          </div>
          <div className="fieldrow">
            New track
            <Money
              caption="New track"
              amount={q.capital.building.trackCost}
              items={["newTrack"]}
              detail={
                q.capital.building.km.toFixed(1) +
                " km between stations, paid once."
              }
            />
          </div>
        </>
      )}
      <div className="fieldrow">
        Cash after purchases
        <Money
          caption="After purchases"
          amount={g.capital - q.capital.total}
          detail="Available cash less planned purchases."
        />
      </div>
    </>
  );
}

export function Stats({ game: g }: { game: Career }) {
  const q = quote(g);
  return (
    <>
      <div className="fieldrow">
        Active lines <b>{g.lines.length}</b>
      </div>
      <div className="fieldrow">
        Scheduled vehicles{" "}
        <b>{q.rows.reduce((n, r) => n + r.fleet.scheduled, 0)}</b>
      </div>
      <div className="fieldrow">
        Spare vehicles <b>{q.rows.reduce((n, r) => n + r.fleet.spares, 0)}</b>
      </div>
      <div className="fieldrow">
        New rides today <b>{q.net.toLocaleString()}</b>
      </div>
      <h2>Last 60 days</h2>
      {g.history.length === 0 ? (
        <p>
          Run your first day to see rider counts, waits and on-time performance
          here.
        </p>
      ) : (
        <table className="history">
          <thead>
            <tr>
              <th>Day</th>
              <th>New rides</th>
              <th>Profit</th>
              <th>Wait</th>
              <th>On time</th>
            </tr>
          </thead>
          <tbody>
            {[...g.history].reverse().map((r) => (
              <tr key={r.day}>
                <td title={dateLabel(r.day)}>{r.day}</td>
                <td>{r.net.toLocaleString()}</td>
                <td>
                  <Money
                    caption={dateLabel(r.day)}
                    amount={r.balance}
                    detail={
                      "Fares " +
                      currency(r.revenue) +
                      " less service, rentals and response " +
                      currency(r.expenses + r.response)
                    }
                  />
                </td>
                <td>{Math.round(r.wait)}m</td>
                <td>{Math.round(r.reliability)}%</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}
