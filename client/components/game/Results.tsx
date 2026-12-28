import { grade, nextDay, quote, totalRiders, score } from "@/lib/game/career";
import { currency, Money } from "./Money";
import { Tutorial } from "./Tutorial";
import Network from "./Network";
import type { GameProps } from "./Plan";

export function Results({
  game: g,
  update,
  exit,
}: GameProps & { exit: () => void }) {
  const r = g.history.at(-1)!;
  const over = g.phase === "over",
    ending = g.phase === "ending";
  const q = quote(g);
  const next = nextDay(g);
  const change = r.approval - (g.history.at(-2)?.approval ?? 60);
  return (
    <>
      <Network lines={g.lines} />
      <section className="desk">
        <div className="scroll">
          <div className="eyebrow">Daily report · Day {g.day}</div>
          <h1>
            {over
              ? "Office closed"
              : ending
                ? "Ten years · Grade " + grade(g)
                : "Day " + g.day + " results"}
          </h1>
          {g.period && (
            <div className="request">
              <b>{g.period.days} days simulated</b>
              <div className="fieldrow">
                Paid rides <strong>{g.period.rides.toLocaleString()}</strong>
              </div>
              <div className="fieldrow">
                Total profit{" "}
                <Money
                  full
                  amount={g.period.profit}
                  caption="Period profit"
                  detail="Total fares less daily service, rentals and responses."
                />
              </div>
              <div className="fieldrow">
                Purchases{" "}
                <Money
                  amount={-g.period.purchases}
                  caption="Period purchases"
                  detail="New buses and upgrades, counted once."
                />
              </div>
              <p>Below are the final day’s results.</p>
            </div>
          )}
          <Tutorial game={g} update={update} />
          {ending && (
            <p>
              {score(g).toFixed(1)} points · Final approval + one per 100,000
              new rides + one per 45 days of rail service (up to 80) + one per
              30 days of operating costs held in cash (up to 24). A from 200, B
              from 170, C from 110.
            </p>
          )}
          {over && (
            <p role="alert">
              Your cash balance fell below zero. Try fewer departures or build a
              reserve before expanding.
            </p>
          )}
          {(ending || over) && (
            <p>
              {totalRiders(g).toLocaleString()} new rides across {g.day} days ·{" "}
              {g.lines.length} active routes · {g.approval}% approval
            </p>
          )}
          <div className="reportStats">
            <div>
              <strong>{r.net.toLocaleString()}</strong>New rides today
            </div>
            <div>
              <strong>{r.reliability.toFixed(1)}%</strong>On time
            </div>
            <div>
              <strong>{r.wait.toFixed(1)} min</strong>Average wait
            </div>
            <div>
              <strong>{Math.round(r.peak * 100)}%</strong>Peak load
            </div>
          </div>
          <p>
            Modelled · {r.gross.toLocaleString()} paid rides before diversion ·{" "}
            {r.denied} left behind today
          </p>
          <p>
            Approval {r.approval}% · {change >= 0 ? "+" : ""}
            {change} {Math.abs(change) === 1 ? "point" : "points"} today
          </p>
          <div className="request">
            <b>Highlight</b>
            <p>{r.highlight}</p>
          </div>
          <p>
            <b>Next challenge</b> · {r.problem}
          </p>
          <h2>Finances</h2>
          <div className="fieldrow">
            Fares{" "}
            <Money
              amount={r.revenue}
              caption="Net fares"
              detail={r.gross.toLocaleString() + " rides × " + currency(g.fare)}
              items={["fare"]}
            />
          </div>
          <div className="fieldrow">
            Service{" "}
            <Money
              amount={-r.expenses + r.rental}
              caption="Operating cost"
              detail={q.rows
                .map((row) => row.line.name + " " + currency(row.service.total))
                .join(" · ")}
              items={["busHour", "toll", "trainHour", "track"]}
            />
          </div>
          {!!r.rental && (
            <div className="fieldrow">
              Train rental{" "}
              <Money
                amount={-r.rental}
                caption="Daily rental"
                items={["coachRail", "locomotive"]}
                detail="One locomotive and 12 cars per rented set, spread over 30 years."
              />
            </div>
          )}
          <div className="fieldrow">
            Responses{" "}
            <Money
              amount={-r.response}
              caption="Incident response"
              items={["response", "spare"]}
            />
          </div>
          <div className={r.balance < 0 ? "fieldrow warning" : "fieldrow"}>
            <strong>Daily profit</strong>
            <Money
              full
              amount={r.balance}
              caption="Daily profit"
              detail="Fares less service, rentals and incident costs."
            />
          </div>
          <div className="fieldrow">
            One-time purchases{" "}
            <Money
              amount={-r.capitalSpent}
              caption="One-time investments"
              items={[
                "coach",
                "double",
                "terminal",
                "priority",
                "coachRail",
                "locomotive",
              ]}
            />
          </div>
        </div>
        <footer>
          <div className="fieldrow">
            <strong>Closing cash</strong>
            <Money
              full
              amount={g.capital}
              caption="Closing cash"
              detail={
                currency(g.capital - r.balance + r.capitalSpent) +
                " opening cash plus daily profit less one-time purchases."
              }
            />
          </div>
          <button
            className="primary wide"
            onClick={() => (over ? exit() : update(next))}
          >
            {over
              ? "Return to menu"
              : ending
                ? "Continue endless play"
                : next.phase === "ending"
                  ? "See ten-year grade"
                  : "Plan day " + next.day}
          </button>
        </footer>
      </section>
    </>
  );
}
