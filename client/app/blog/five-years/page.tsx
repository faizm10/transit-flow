import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { SpecMeta } from "@/components/marketing/spec";
import { CashChart } from "./CashChart";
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
    images: [`${SITE_URL}/blog/five-years/yonge-after.webp`],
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

const cashLines = [
  {
    name: "Busy streets, no TTC",
    color: "var(--c1)",
    points: data.results[1].cash,
  },
  {
    name: "Busy streets, TTC",
    color: "var(--c2)",
    points: data.results[2].cash,
  },
  { name: "Around the TTC", color: "var(--c3)", points: data.results[3].cash },
];
const dollars = (n: number) =>
  (n < 0 ? "−" : "") + "$" + Math.abs(n).toLocaleString("en-CA");

const caption = "mt-3 text-sm leading-normal text-[var(--landing-muted)]";
function Shot({
  file,
  alt,
  label,
  children,
}: {
  file: string;
  alt: string;
  label?: string;
  children: React.ReactNode;
}) {
  return (
    <figure>
      {label && (
        <div className="mb-2 font-semibold text-[var(--landing-ink)]">
          {label}
        </div>
      )}
      <a
        href={`/blog/five-years/${file}.webp`}
        aria-label={`Open full-size picture: ${alt}`}
      >
        <Image
          src={`/blog/five-years/${file}.webp`}
          alt={alt}
          width={2000}
          height={1280}
          sizes="(min-width: 46rem) 42rem, 100vw"
          className="h-auto w-full rounded-lg border border-[var(--landing-border)]"
        />
      </a>
      <figcaption className={caption}>{children}</figcaption>
    </figure>
  );
}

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
          items={["27.12.26", "Faiz Mustansar", "Simulation", "5 min"]}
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
        <figure className="[--c1:#257de0] [--c2:#f47230] [--c3:#00b894] dark:[--c1:#338ced] dark:[--c2:#e76624] dark:[--c3:#00a888]">
          <div className="mb-2 font-semibold text-[var(--landing-ink)]">
            Cash in the bank
          </div>
          <CashChart lines={cashLines} />
          <figcaption className={caption}>
            Average of eight runs. The drop in 2031 is the{" "}
            {millions(data.firstTrainBuild)} train.
          </figcaption>
        </figure>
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
        <Shot
          file="busy-streets"
          alt="Career mode on January 6, 2032 with $28,100,839 in cash. Four bus lines cross Toronto and Mississauga, and a dashed train line joins Union and Exhibition."
        >
          One Busy streets run after five years. The dashed purple line is the
          train.
        </Shot>

        <h2 className={h2}>Then we added the TTC</h2>
        <p>
          The first version of the game ignored local transit, so a new Yonge
          bus never had to compete with the subway beneath it. Career mode now
          has an optional <strong>Include the TTC</strong> setting that adds 218
          routes from the TTC’s published timetable.
        </p>
        <Shot
          file="yonge-before"
          label="Before: no TTC"
          alt="The Yonge bus from Union to North York on day one without the TTC. Forecast daily profit is $16,931."
        >
          The Yonge bus on day one. It’s forecast to make{" "}
          {dollars(data.compare[0].before.profit)} a day.
        </Shot>
        <Shot
          file="yonge-after"
          label="After: TTC included"
          alt="The same Yonge bus with TTC subway, streetcar and bus routes on the map. Forecast daily profit is minus $4,355."
        >
          The same bus on the same day, now losing{" "}
          {dollars(-data.compare[0].after.profit)}. Line 1, in yellow, runs
          along the same street.
        </Shot>
        <p>Here is the first weekday for three 30-minute bus lines.</p>
        <div
          className="overflow-x-auto"
          tabIndex={0}
          role="region"
          aria-label="Three bus lines before and after adding the TTC"
        >
          <table className="w-full text-left text-[0.9375rem] tabular-nums">
            <thead>
              <tr>
                {[
                  "Line",
                  "Rides before",
                  "Rides after",
                  "Profit before",
                  "Profit after",
                ].map((label) => (
                  <th key={label} scope="col" className={cell}>
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.compare.map(({ name, before, after }) => (
                <tr key={name}>
                  <th scope="row" className={cell + " font-medium"}>
                    {name}
                  </th>
                  <td className={cell}>
                    {before.rides.toLocaleString("en-CA")}
                  </td>
                  <td className={cell}>
                    {after.rides.toLocaleString("en-CA")}
                  </td>
                  <td className={cell}>{dollars(before.profit)}</td>
                  <td className={cell}>{dollars(after.profit)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p>
          The subway took most of the riders on Yonge and Bloor West. Hamilton
          is beyond the TTC’s reach, so nothing changed there. When we repeated
          the Busy streets plan, all eight careers ran out of money in May 2028.
        </p>
        <Shot
          file="bankrupt"
          alt="The Office closed screen on May 11, 2028, day 492, with a closing balance of minus $2,164."
        >
          One of the eight careers on its last day, May 11, 2028.
        </Shot>
        <p>
          <strong>Around the TTC</strong> started in Hamilton instead, then
          added Oshawa, Mississauga and Richmond Hill. From year two its seven
          lines made about {millions(profitIn(3, 4))} a year. It finished with{" "}
          {millions(around.cash)}, a few months short of the{" "}
          {millions(data.suburbanTrainBuild)} needed for a train between
          Erindale and Cooksville.
        </p>
        <Shot
          file="around-ttc"
          alt="Career mode on January 6, 2032 with $63,692,525 in cash and bus lines in Hamilton, Mississauga, Markham and Oshawa, mostly outside the TTC network."
        >
          One Around the TTC run after five years, with its lines mostly outside
          Toronto.
        </Shot>
        <details className="text-[0.9375rem]">
          <summary className="cursor-pointer font-medium">
            Cash at the end of each year
          </summary>
          <div
            className="overflow-x-auto"
            tabIndex={0}
            role="region"
            aria-label="Average cash at the end of each year"
          >
            <table className="mt-3 w-full text-left tabular-nums">
              <thead>
                <tr>
                  {["Plan", "1", "2", "3", "4", "5"].map((label) => (
                    <th key={label} scope="col" className={cell}>
                      {label === "Plan" ? label : `Year ${label}`}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {data.results.slice(1).map(({ runs }, i) => (
                  <tr key={cashLines[i].name}>
                    <th scope="row" className={cell + " font-medium"}>
                      {cashLines[i].name}
                    </th>
                    {[0, 1, 2, 3, 4].map((year) => (
                      <td key={year} className={cell}>
                        {runs.every((r) => r.survived || year === 0)
                          ? millions(mean(runs.map((r) => r.annual[year].cash)))
                          : "Bankrupt"}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>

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
          <Link href="/map?mode=career">Try career mode</Link> and see if you can.
        </p>
      </div>
    </article>
  );
}
