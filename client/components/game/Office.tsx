import {
  BusFront,
  ChartNoAxesColumn,
  Route,
  TrainFront,
  Wallet,
} from "lucide-react";
import { quote, type Career } from "@/lib/game/career";
import { costs } from "@/lib/game/costs";
import { Money, currency } from "./Money";
import type { GameProps } from "./Plan";

const tools = [
  ["routes", "Lines", "My network", Route],
  ["build", "Build", "Create line", BusFront],
  ["rail", "Rail", "Rail", TrainFront],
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
  const high = Math.max(1, ...options.map((o) => o.net));
  const y = (n: number) => 105 - (90 * n) / high;
  return (
    <>
      <div className="ledger">
        <div>
          <b>Annual budget</b>
          <span>Last year</span>
          <span>Plan</span>
        </div>
        <div>
          Funding
          <span>
            {last ? (
              <Money
                amount={
                  last.balance + last.expenses + last.response - last.revenue
                }
                caption="Prior funding"
                detail="Operating grant plus regional contribution."
              />
            ) : (
              "—"
            )}
          </span>
          <Money
            amount={g.operating + q.railGrant}
            caption="Funding"
            detail="Your annual grant plus any rail contribution."
          />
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
            detail={q.net.toLocaleString() + " new rides × " + currency(g.fare)}
          />
        </div>
        <div>
          Service
          <span>
            {last ? (
              <Money amount={-last.expenses} caption="Prior service" />
            ) : (
              "—"
            )}
          </span>
          <Money
            amount={-q.expenses}
            caption="Yearly service"
            items={[
              "busHour",
              "toll",
              ...(q.railGrant ? ["trainHour" as const, "track" as const] : []),
            ]}
            detail={q.rows
              .map((r) => r.line.name + " " + currency(r.service.total))
              .join(" · ")}
          />
        </div>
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
          <b>Balance</b>
          <span>
            {last ? (
              <Money amount={last.balance} caption="Prior balance" />
            ) : (
              "—"
            )}
          </span>
          <Money
            amount={q.balance}
            caption="Annual balance"
            detail="Funding plus fares, less service. Incident decisions are extra."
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
            <small>{options[i].net.toLocaleString()} rides</small>
          </button>
        ))}
      </div>
      {g.lines.length ? (
        <>
          <svg
            className="fare-chart"
            viewBox="0 0 300 124"
            role="img"
            aria-label="Forecast annual new rides for each fare"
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
                .map((o, i) => 20 + i * 130 + "," + y(o.net))
                .join(" ")}
              stroke="var(--plot)"
              strokeWidth="2.5"
              fill="none"
            />
            {options.map((o, i) => (
              <circle
                key={i}
                cx={20 + i * 130}
                cy={y(o.net)}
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
      <div className="fieldrow">
        Upgrades
        <Money
          caption="Upgrades"
          amount={q.capital.upgrades}
          items={["priority", "terminal"]}
        />
      </div>
      {!!q.councilGrant && (
        <div className="fieldrow">
          Council credit
          <Money
            amount={-q.councilGrant}
            items={["coach"]}
            caption="Council credit"
          />
        </div>
      )}
      <div className="fieldrow">
        Capital remaining
        <Money
          caption="After purchases"
          amount={g.capital - q.capital.total}
          detail="Available capital less planned purchases, including any council credit."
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
        New rides / year <b>{q.net.toLocaleString()}</b>
      </div>
      <h2>Service history</h2>
      {g.history.length === 0 ? (
        <p>
          Run your first weekday to see rider counts, waits and on-time
          performance here.
        </p>
      ) : (
        <table className="history">
          <thead>
            <tr>
              <th>Year</th>
              <th>New rides</th>
              <th>Wait</th>
              <th>On time</th>
            </tr>
          </thead>
          <tbody>
            {[...g.history].reverse().map((r) => (
              <tr key={r.year}>
                <td>{r.year}</td>
                <td>{r.net.toLocaleString()}</td>
                <td>{Math.round(r.wait)} min</td>
                <td>{Math.round(r.reliability)}%</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}
