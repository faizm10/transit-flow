import type { Metadata } from "next";
import Link from "next/link";
import { SpecMeta } from "@/components/marketing/spec";
import data from "@/lib/game/fiveYears.json";

const SITE_URL =
  process.env.NEXT_PUBLIC_SITE_URL ?? "https://transit-flow-two.vercel.app";
const title = "Two buses, one train, five years";
const description =
  "Results from a five-year run of TransitFlow career mode, and how the simulation reached them.";

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: `${SITE_URL}/blog/five-years` },
  openGraph: {
    title: `${title} — TransitFlow`,
    description,
    url: `${SITE_URL}/blog/five-years`,
  },
};

const h2 =
  "mt-10 font-[family-name:var(--font-hanken)] text-[1.75rem] font-medium leading-tight tracking-[-0.02em] text-[var(--landing-ink)]";
const cell =
  "border-b border-[var(--landing-border)] py-3 pr-3 sm:pr-5 align-top";

const mean = (values: number[]) =>
  values.reduce((sum, n) => sum + n, 0) / values.length;
const millions = (n: number) =>
  (n < 0 ? "−" : "") + "$" + (Math.abs(n) / 1e6).toFixed(1) + "M";

// Every figure below averages the same eight seeded careers.
const rows = data.results.map(({ name, runs }) => {
  const total = (key: "rides" | "profit") =>
    mean(runs.map((r) => r.annual.reduce((sum, y) => sum + y[key], 0)));
  return {
    name,
    cash: mean(runs.map((r) => r.cash)),
    rides: total("rides"),
    profit: total("profit"),
    approval: mean(runs.map((r) => r.approval)),
    yearly: runs[0].annual.map((_, i) =>
      mean(runs.map((r) => r.annual[i].cash)),
    ),
  };
});
const [single, network, train] = rows;
const stations = 3 * data.stationBenchmark;

export default function FiveYearsPost() {
  return (
    <article className="mx-auto w-full max-w-[46rem] flex-1 px-5 pb-32 pt-14 lg:px-8">
      <Link
        href="/blog"
        className="font-[family-name:var(--landing-mono)] text-[0.6875rem] uppercase tracking-[0.1em] text-[var(--landing-muted)] transition-colors hover:text-[var(--landing-ink)]"
      >
        ← Blog
      </Link>

      <header className="mb-12 mt-8 flex flex-col gap-4 border-b border-[var(--landing-border)] pb-10">
        <SpecMeta
          items={["27.12.26", "Faiz Mustansar", "Simulation", "3 min"]}
        />
        <h1 className="font-[family-name:var(--font-hanken)] text-[2.6rem] font-normal leading-[1.05] tracking-[-0.028em] text-[var(--landing-ink)] sm:text-[3.1rem]">
          {title}
        </h1>
        <p className="text-[1.15rem] leading-[1.55] text-[var(--landing-muted)]">
          We ran career mode from January 2027 to January 2032. The buses
          roughly broke even. The train made so much money that it showed us
          what the game is missing.
        </p>
      </header>

      <div className="flex min-w-0 flex-col gap-6 text-[1.0625rem] leading-[1.72] text-[var(--landing-fg)] [&_p:not(.text-sm)]:text-[1.0625rem]! [&_p:not(.text-sm)]:leading-[1.72]! [&_p:not(.text-sm)]:text-[var(--landing-fg)]! [&_a]:font-medium [&_a]:text-[var(--landing-accent)] [&_a:hover]:underline [&_strong]:font-semibold [&_strong]:text-[var(--landing-ink)]">
        <p>
          Each career started with $11.75M and today’s GO network running in the
          background. We tried three plans, eight times each, with different
          weather, breakdowns and passenger arrivals. That is{" "}
          {data.days.toLocaleString("en-CA")} simulated days per career.
        </p>

        <h2 className={h2}>The results</h2>
        <div
          className="overflow-x-auto"
          tabIndex={0}
          role="region"
          aria-label="Results after five years"
        >
          <table className="w-full text-left text-[0.9375rem] tabular-nums">
            <thead>
              <tr>
                {["Plan", "Paid rides", "Profit", "Final cash"].map((label) => (
                  <th key={label} scope="col" className={cell}>
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.name}>
                  <th scope="row" className={cell + " font-medium"}>
                    {r.name}
                  </th>
                  <td className={cell}>{(r.rides / 1e6).toFixed(1)}M</td>
                  <td className={cell}>{millions(r.profit)}</td>
                  <td className={cell}>{millions(r.cash)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-sm text-[var(--landing-muted)]">
          Averages of eight runs. Profit is fares less service, train rental and
          incident costs. Final cash also subtracts the buses bought.
        </p>
        <p>
          <strong>One bus route</strong> ran hourly between Highway 407 and Port
          Credit. It earned {millions(single.profit)} over five years, which
          doesn’t pay back its $3.2M in coaches. It finished with{" "}
          {Math.round(single.approval)}% approval.
        </p>
        <p>
          <strong>The bus network</strong> added Confederation to Streetsville
          on day one. It carried nearly twice as many riders and slowly lost
          money. In the run we broke down, weekdays made about $2.2M. Weekend
          losses and incident callouts took back roughly $1.2M each. We checked
          for a third route every 90 days, but never had the cash to buy its
          coaches and keep $1.5M in reserve.
        </p>
        <p>
          <strong>One train</strong> ran every 30 minutes between downtown
          Toronto, midtown and North York. It ended with {millions(train.cash)}.
        </p>

        <h2 className={h2}>Why the train result is wrong</h2>
        <p>
          The game puts about 374,000 people within 2 km of those three stations
          and assumes 13% of that number ride each weekday. It doesn’t know the
          TTC subway already serves that corridor, because the model leaves out
          local transit.
        </p>
        <p>
          It also builds the line for free. Players rent trains and pay for
          track access, but not for stations or construction. Three stations at
          the price of GO’s Bloomington station would cost about{" "}
          {millions(stations)} in 2026 dollars. That is more than the train’s
          entire five-year profit of {millions(train.profit)}, before laying any
          track.
        </p>
        <p>
          So treat this as a balance bug, not a business case. The bus results
          are closer to what we intended, though they rest on estimates too.
        </p>

        <h2 className={h2}>How the simulation decides</h2>
        <p>
          No AI makes choices during a run. The game follows fixed rules, and
          the same starting seed always gives the same result. Every day it does
          four things.
        </p>
        <ol className="flex list-decimal flex-col gap-3 pl-6">
          <li>
            <strong>Estimates riders.</strong> It starts with commuting flows or
            nearby residents, then adjusts for travel time, frequency, fare and
            how reliable the service has been.
          </li>
          <li>
            <strong>Runs the timetable.</strong> Passengers arrive through the
            day, queue, board until the vehicle is full and sometimes give up.
            Rush-hour traffic slows buses. Weekends draw 75% of weekday demand.
          </li>
          <li>
            <strong>Adds trouble.</strong> Breakdowns happen year-round and snow
            falls from December to February. In these runs we paid for every
            response.
          </li>
          <li>
            <strong>Settles the cash.</strong> Each ride pays $7.54, the average
            in Metrolinx’s 2026–27 budget. Costs come out and the balance
            carries into tomorrow.
          </li>
        </ol>
        <p>
          Some inputs are published figures. Others, including the $210 bus hour
          and the 13% train ridership rate, are our own estimates.{" "}
          <a href="https://github.com/faizm10/transit-flow/blob/feat/career-mode/docs/research/game-economy.md">
            See every formula and source
          </a>
          .
        </p>

        <h2 className={h2}>Which AI models built it</h2>
        <p>
          GPT-6.3 Astra, running in Codex at extra-high reasoning effort, wrote
          most of career mode. Claude Opus 5.6, in Claude Code, then found that
          copies of the same line could each collect the full fares, and fixed
          it. Claude also wrote the script for this experiment, ran it and
          drafted this post.
        </p>

        <h2 className={h2}>What five years leaves out</h2>
        <p>
          This isn’t a forecast. Population, fares, costs and the GO timetable
          stay frozen for all five years, so each year looks much like the last.
          The bus network’s cash went from {millions(network.yearly[0])} after
          year one to {millions(network.yearly[4])} after year five. Holidays
          and transfers between player lines aren’t modelled either.
        </p>
        <p>
          Charging for stations and track would be the obvious fix.{" "}
          <Link href="/play">Try career mode</Link> and see if you can beat the
          buses.
        </p>
      </div>
    </article>
  );
}
