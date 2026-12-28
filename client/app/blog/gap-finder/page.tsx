import type { Metadata } from "next";
import data from "@/public/gotransit/derived/network_gaps.json";
import Link from "next/link";

import { SpecMeta } from "@/components/marketing/spec";

const SITE_URL =
  process.env.NEXT_PUBLIC_SITE_URL ?? "https://transit-flow-two.vercel.app";

export const metadata: Metadata = {
  title: "Where should the next route go?",
  description:
    "Five proposed buses ranked by travel demand, GO connections and estimated operating costs.",
  alternates: { canonical: `${SITE_URL}/blog/gap-finder` },
  openGraph: {
    title: "Where should the next route go? — TransitFlow",
    description:
      "How TransitFlow compares 32 potential bus routes.",
    url: `${SITE_URL}/blog/gap-finder`,
  },
};

const h2 =
  "mt-16 font-[family-name:var(--font-hanken)] text-[1.75rem] font-medium leading-tight tracking-[-0.02em] text-[var(--landing-ink)]";
const h3 =
  "mt-10 font-[family-name:var(--font-hanken)] text-[1.3rem] font-medium tracking-[-0.015em] text-[var(--landing-ink)]";

// ── Page ──────────────────────────────────────────────────────────────────────

export default function GapFinderPost() {
  return (
    <article className="mx-auto max-w-[46rem] flex-1 px-5 pb-32 pt-14 lg:px-8">
      <Link
        href="/blog"
        className="font-[family-name:var(--landing-mono)] text-[0.6875rem] uppercase tracking-[0.1em] text-[var(--landing-muted)] transition-colors hover:text-[var(--landing-ink)]"
      >
        ← Blog
      </Link>

      <header className="mb-12 mt-8 flex flex-col gap-4 border-b border-[var(--landing-border)] pb-10">
        <SpecMeta items={["27.12.26", "Faiz Mustansar", "Product", "2 min"]} />
        <h1 className="font-[family-name:var(--font-hanken)] text-[2.6rem] font-normal leading-[1.05] tracking-[-0.028em] text-[var(--landing-ink)] sm:text-[3.1rem]">
          Where should the next route go?
        </h1>
        <p className="text-[1.15rem] leading-[1.55] text-[var(--landing-muted)]">
          TransitFlow has always let you draw a route anywhere. Now it can tell
          you where a route is worth drawing.
        </p>
      </header>

      <div className="flex flex-col gap-6 text-[1.0625rem] leading-[1.72] text-[var(--landing-fg)] [&_a]:font-medium [&_a]:text-[var(--landing-accent)] [&_a:hover]:underline [&_strong]:font-semibold [&_strong]:text-[var(--landing-ink)]">
        <p>
          To get from Cornell to Maple on GO, the quickest morning trip in our sample goes south to Union before heading back north.
          A bus via Unionville could cut that 135-minute trip to an estimated 43 minutes.
          Local services may offer a quicker alternative today.
        </p>
        <h2 className={h2}>Five routes to try</h2>
        {data.gaps.map(g => (
          <section key={g.id}>
            <h3 className={h3}>{g.headline}</h3>
            <p>{g.note} The scheduled GO trip takes {g.current.minutes} minutes. We estimate {g.proposedMin} minutes by direct bus.</p>
            <p className="text-sm">{g.stops.map(s => s.name).join(" → ")}</p>
          </section>
        ))}
        <h2 className={h2}>What earned a place</h2>
        <p>We compared 32 corridors. We checked direct service, then followed actual GO connections leaving between 6 and 10 am on January 6, 2027. A missing connection gets no invented time. Proposed times use road routing with allowances for traffic and stops.</p>
        <p>Municipal commuting flows and regional travel survey shares give us a rough sense of demand. We also score minutes saved, transfers removed, operating cost per ride and evidence strength. Shared segments go to the higher scorer. This approach can miss trips to class or a weekend away.</p>
        <p><a href="https://github.com/faizm10/transit-flow/blob/main/docs/research/gap-finder.md">Read the scores and sources</a> or open <Link href="/map">Gap Finder on the map</Link>. Select a proposal and choose Design this route to bring every stop into the builder.</p>
      </div>
    </article>
  );
}
