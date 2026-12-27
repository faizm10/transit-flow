import { grade, nextYear, quote, totalRiders, score } from "@/lib/game/career";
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
  const next = nextYear(g);
  const change = r.approval - (g.history.at(-2)?.approval ?? 60);
  return (
    <>
      <Network lines={g.lines} />
      <section className="desk">
        <div className="scroll">
          <div className="eyebrow">Annual report / Year {g.year}</div>
          <h1>
            {over
              ? "Office closed"
              : ending
                ? "Ten years · Grade " + grade(g)
                : "Year " + g.year + " results"}
          </h1>
          <Tutorial game={g} update={update} />
          {ending && (
            <p>
              {score(g).toFixed(1)} points · Final approval + one per 100,000
              new rides + 22 per year of rail service − 15 per outstanding
              deficit. A from 200, B from 170, C from 110.
            </p>
          )}
          {over && (
            <p role="alert">
              Three consecutive operating deficits ended your career. Try fewer
              departures or build a reserve before expanding.
            </p>
          )}
          {(ending || over) && (
            <p>
              {totalRiders(g).toLocaleString()} new rides across {g.year} years
              · {g.lines.length} active routes · {g.approval}% approval
            </p>
          )}
          <div className="reportStats">
            <div>
              <strong>{r.net.toLocaleString()}</strong>New rides / year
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
            Modelled · {r.gross.toLocaleString()} annual rides before diversion
            · {r.denied} left behind on the sample day
          </p>
          <p>
            Approval {r.approval}% · {change >= 0 ? "+" : ""}
            {change} points this year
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
            Operating grant{" "}
            <Money
              amount={g.operating}
              caption="Annual grant"
              detail="Funding for service only. Unused money expires."
            />
          </div>
          {q.railGrant > 0 && (
            <div className="fieldrow">
              Rail partner{" "}
              <Money
                amount={q.railGrant}
                caption="Regional match"
                detail="80% of rail service costs."
              />
            </div>
          )}
          <div className="fieldrow">
            Fares{" "}
            <Money
              amount={r.revenue}
              caption="Net fares"
              detail={
                r.net.toLocaleString() + " new rides × " + currency(g.fare)
              }
              items={["fare"]}
            />
          </div>
          <div className="fieldrow">
            Service{" "}
            <Money
              amount={-r.expenses}
              caption="Operating cost"
              detail={q.rows
                .map((row) => row.line.name + " " + currency(row.service.total))
                .join(" · ")}
              items={["busHour", "toll", "trainHour", "track"]}
            />
          </div>
          <div className="fieldrow">
            Responses{" "}
            <Money
              amount={-r.response}
              caption="Incident response"
              items={["response", "spare"]}
            />
          </div>
          <div className={r.balance < 0 ? "fieldrow warning" : "fieldrow"}>
            <strong>Operating balance</strong>
            <Money
              full
              amount={r.balance}
              caption="Operating balance"
              detail="Grants plus fares less service and incident costs."
            />
          </div>
          {!!r.councilGrant && (
            <div className="fieldrow">
              Council paid toward buses
              <Money
                amount={r.councilGrant}
                caption="Council grant"
                items={["coach"]}
                detail="Already deducted from capital spent. This grant does not pay for operations."
              />
            </div>
          )}
          <div className="fieldrow">
            Capital spent separately{" "}
            <Money
              amount={r.capitalSpent}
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
          {g.strikes > 0 && !over && (
            <p className="warning">
              Deficit {g.strikes} of 3.{" "}
              {g.strikes === 2
                ? "Forced service cuts apply next year."
                : "Balance next year’s budget to recover."}
            </p>
          )}
          {!over && next.phase === "plan" && (
            <div className="fieldrow">
              Next operating grant{" "}
              <Money
                amount={next.operating}
                caption="Next year"
                detail="Annual grant grows with year, incremental rides and public approval."
              />
            </div>
          )}
        </div>
        <footer>
          <button
            className="primary wide"
            onClick={() => (over ? exit() : update(next))}
          >
            {over
              ? "Return to menu"
              : ending
                ? "Continue endless play"
                : g.year === 10
                  ? "See ten-year grade"
                  : "Plan year " + (g.year + 1)}
          </button>
        </footer>
      </section>
    </>
  );
}
