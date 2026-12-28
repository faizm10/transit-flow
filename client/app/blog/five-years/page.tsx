import type { Metadata } from "next";
import Link from "next/link";
import { SpecMeta } from "@/components/marketing/spec";
import data from "@/lib/game/fiveYears.json";

const SITE_URL =
  process.env.NEXT_PUBLIC_SITE_URL ?? "https://transit-flow-two.vercel.app";
const title = "How long does it take to earn a train?";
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
const rows = data.results.map(({ name, ttc, runs }) => {
  const total = (key: "rides" | "profit") =>
    mean(runs.map((r) => r.annual.reduce((sum, y) => sum + y[key], 0)));
  return {
    name,
    ttc,
    open: runs.every((r) => r.survived),
    cash: mean(runs.map((r) => r.cash)),
    rides: total("rides"),
    profit: total("profit"),
  };
});
const around = rows[3];
const profitIn = (plan: number, year: number) =>
  mean(data.results[plan].runs.map((r) => r.annual[year - 1].profit));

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
          items={["27.12.26", "Faiz Mustansar", "Simulation", "4 min"]}
        />
        <h1 className="font-[family-name:var(--font-hanken)] text-[2.6rem] font-normal leading-[1.05] tracking-[-0.028em] text-[var(--landing-ink)] sm:text-[3.1rem]">
          {title}
        </h1>
        <p className="text-[1.15rem] leading-[1.55] text-[var(--landing-muted)]">
          We ran career mode from January 2027 to January 2032. Without the TTC,
          the best plan opened a train in under four and a half years. With the
          TTC, the same plan went bankrupt.
        </p>
      </header>

      <div className="flex min-w-0 flex-col gap-6 text-[1.0625rem] leading-[1.72] text-[var(--landing-fg)] [&_p:not(.text-sm)]:text-[1.0625rem]! [&_p:not(.text-sm)]:leading-[1.72]! [&_p:not(.text-sm)]:text-[var(--landing-fg)]! [&_a]:font-medium [&_a]:text-[var(--landing-accent)] [&_a:hover]:underline [&_strong]:font-semibold [&_strong]:text-[var(--landing-ink)]">
        <p>
          Each career started with $11.75M and today’s GO network running in the
          background. We tried four plans, eight times each, with different
          weather, breakdowns and passenger arrivals. A full career is{" "}
          {data.days.toLocaleString("en-CA")} simulated days.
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
                {["Plan", "TTC", "Paid rides", "Profit", "Final cash"].map(
                  (label) => (
                    <th key={label} scope="col" className={cell}>
                      {label}
                    </th>
                  ),
                )}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.name + r.ttc}>
                  <th scope="row" className={cell + " font-medium"}>
                    {r.name}
                  </th>
                  <td className={cell}>{r.ttc ? "On" : "Off"}</td>
                  <td className={cell}>{(r.rides / 1e6).toFixed(1)}M</td>
                  <td className={cell}>{millions(r.profit)}</td>
                  <td className={cell}>
                    {r.open ? millions(r.cash) : "Bankrupt"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-sm text-[var(--landing-muted)]">
          Averages of eight runs. Profit is fares less service, train rental and
          incident costs. Final cash also subtracts buses and track.
        </p>
        <p>
          <strong>Suggested buses</strong> ran two of our researched routes,
          Highway 407 to Port Credit and Confederation to Streetsville. Weekdays
          made money, but weekend losses and incident callouts used it up.
        </p>
        <p>
          <strong>Busy streets</strong> put 30-minute buses on Yonge and Bloor
          West, then in Mississauga and on Finch. They made about{" "}
          {millions(profitIn(1, 4))} a year. Every run opened a{" "}
          {millions(data.firstTrainBuild)} train from Union to Exhibition on
          June 13, 2031.
        </p>

        <h2 className={h2}>Then we added the TTC</h2>
        <p>
          The first version of the game ignored local transit, so a new Yonge
          bus never had to compete with the subway beneath it. Career mode now
          has an optional <strong>Include the TTC</strong> setting that adds 218
          routes from the TTC’s published timetable.
        </p>
        <p>
          We opened the same Yonge and Bloor West buses again. The subway took
          about 86% of their riders. All eight careers ran out of money in May
          2028.
        </p>
        <p>
          <strong>Around the TTC</strong> started in Hamilton instead, then
          added Oshawa, Mississauga and Richmond Hill. From year two its seven
          lines made about {millions(profitIn(3, 4))} a year. It finished with{" "}
          {millions(around.cash)}, a few months short of the{" "}
          {millions(data.suburbanTrainBuild)} needed for a train between
          Erindale and Cooksville.
        </p>

        <h2 className={h2}>Why trains now cost money to build</h2>
        <p>
          In our first run, trains only paid rent. One line from downtown to
          North York opened on day one and made $278M in five years. That was a
          balance bug, so we changed the rules and ran everything again.
        </p>
        <p>
          A new station now costs {millions(data.stationCost)}, based on GO’s
          Bloomington station. Track costs {millions(data.trackPerKm)} per
          kilometre. We estimated that from the{" "}
          <a href="https://www.cbc.ca/news/canada/toronto/bowmanville-go-train-expansion-1.6877350">
            $730M Bowmanville extension
          </a>
          , which adds four stations and almost 20 km. That same North York line
          would cost {millions(data.northYorkBuild)} up front. Starting from
          existing GO stations saves the station cost.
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
            how reliable the service has been. Nearby lines and, if you include
            it, the TTC split those riders.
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
          and the share of nearby residents who ride, are our own estimates.{" "}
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
          it. Claude also added the construction costs and the TTC, wrote the
          script for this experiment, ran it and drafted this post.
        </p>

        <h2 className={h2}>What five years leaves out</h2>
        <p>
          This isn’t a forecast. Population, fares, costs and the GO timetable
          stay frozen for all five years, so each year looks much like the last.
          Holidays and transfers between player lines aren’t modelled either.
        </p>
        <p>
          Only the TTC competes. Hamilton, Mississauga, Durham and York Region
          have their own buses, which the game still ignores, so our suburban
          profits are too high. The track price is a rough average and leaves
          out tunnels.
        </p>
        <p>
          None of our careers opened a train with the TTC included.{" "}
          <Link href="/play">Try career mode</Link> and see if you can.
        </p>
      </div>
    </article>
  );
}
