import type { Metadata } from "next";
import Link from "next/link";
import { MAP_LINKS } from "@/lib/mapLinks";
import MarketingShell from "@/components/marketing/MarketingShell";
import MarketingHeader from "@/components/marketing/MarketingHeader";
import MarketingFooter from "@/components/marketing/MarketingFooter";
import { DemoVideo } from "@/components/marketing/DemoVideo";
import { CornerButton } from "@/components/marketing/spec";
import { FadeUp } from "@/components/marketing/LandingAnimations";

const SITE_URL =
  process.env.NEXT_PUBLIC_SITE_URL ?? "https://transit-flow-two.vercel.app";

const DESCRIPTION =
  "Design the GO network you wish ran. Start from today's timetable, draw the line, and simulate the operating day.";

export const metadata: Metadata = {
  title: "TransitFlow — Design the GO network you wish ran",
  description: DESCRIPTION,
  alternates: { canonical: SITE_URL },
  openGraph: {
    title: "TransitFlow — Design the GO network you wish ran",
    description: DESCRIPTION,
    url: SITE_URL,
    type: "website",
  },
};

const POINTS = [
  {
    n: "01",
    title: "Read today's service",
    body: "Every GO train and bus, with the stops and headways the timetable actually publishes.",
  },
  {
    n: "02",
    title: "Propose the line",
    body: "Extend a corridor or draw a new one, then set how often it should run.",
  },
  {
    n: "03",
    title: "Run the operating day",
    body: "Watch your service move beside the trains and buses already on the network.",
  },
] as const;

const jsonLd = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "Organization",
      "@id": `${SITE_URL}/#organization`,
      name: "TransitFlow",
      url: SITE_URL,
      logo: {
        "@type": "ImageObject",
        url: `${SITE_URL}/landing-page.png`,
      },
      sameAs: ["https://github.com/faizm10/transit-flow"],
    },
    {
      "@type": "WebSite",
      "@id": `${SITE_URL}/#website`,
      url: SITE_URL,
      name: "TransitFlow",
      description: DESCRIPTION,
      publisher: { "@id": `${SITE_URL}/#organization` },
    },
    {
      "@type": "SoftwareApplication",
      name: "TransitFlow",
      url: SITE_URL,
      applicationCategory: "BusinessApplication",
      operatingSystem: "Web",
      offers: { "@type": "Offer", price: "0", priceCurrency: "CAD" },
      description: DESCRIPTION,
      publisher: { "@id": `${SITE_URL}/#organization` },
    },
  ],
};

export default function LandingPage() {
  return (
    <MarketingShell>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />
      <MarketingHeader />

      <section className="marketing-dot-bg px-5 pb-20 pt-16 lg:px-8 lg:pb-28 lg:pt-24">
        <div className="mx-auto max-w-5xl">
          <div className="mx-auto max-w-3xl text-center">
            <FadeUp>
              <p className="font-[family-name:var(--landing-mono)] text-[0.6875rem] uppercase tracking-[0.16em] text-[var(--landing-accent)]">
                Service planning for GO Transit
              </p>
            </FadeUp>

            <FadeUp delay={0.08}>
              <h1 className="mt-5 text-balance font-[family-name:var(--font-hanken)] text-[2.75rem] font-normal leading-[0.98] tracking-[-0.04em] text-[var(--landing-ink)] sm:text-[4.5rem]">
                Design the GO network
                <span className="mt-2 block text-[var(--landing-accent)]">
                  you wish ran.
                </span>
              </h1>
            </FadeUp>

            <FadeUp delay={0.16}>
              <p className="mx-auto mt-6 max-w-xl text-pretty text-lg leading-relaxed text-[var(--landing-muted)]">
                Start from the timetable in service today. Draw the line you think should exist, and simulate the operating day.
              </p>
            </FadeUp>

            <FadeUp delay={0.24}>
              <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
                <CornerButton href={MAP_LINKS.exploreNetwork} solid>
                  Explore GO routes
                </CornerButton>
                <CornerButton href={MAP_LINKS.designFresh}>Design a route</CornerButton>
              </div>
              <p className="mt-4 font-[family-name:var(--landing-mono)] text-[0.6875rem] uppercase tracking-[0.12em] text-[var(--landing-faint)]">
                Live GTFS · No account · Open source
              </p>
            </FadeUp>
          </div>

          <FadeUp delay={0.32} className="mt-14">
            <figure className="overflow-hidden border border-[var(--landing-border)] bg-[var(--landing-elevated)] shadow-[0_30px_80px_-36px_rgba(0,0,0,0.55)]">
              <figcaption className="flex items-center justify-between gap-4 border-b border-[var(--landing-border)] px-4 py-2.5">
                <span className="font-[family-name:var(--font-hanken)] text-sm text-[var(--landing-ink)]">
                  Workspace
                </span>
                <span className="font-[family-name:var(--landing-mono)] text-[0.6875rem] uppercase tracking-[0.1em] text-[var(--landing-faint)]">
                  1 min
                </span>
              </figcaption>
              <DemoVideo />
            </figure>
          </FadeUp>

          <FadeUp delay={0.4}>
            <div className="mt-16 grid gap-10 sm:grid-cols-3 sm:gap-8">
              {POINTS.map(({ n, title, body }) => (
                <div key={n}>
                  <p className="font-[family-name:var(--landing-mono)] text-[0.6875rem] tracking-[0.14em] text-[var(--landing-accent)]">
                    {n}
                  </p>
                  <h2 className="mt-3 font-[family-name:var(--font-hanken)] text-xl font-medium tracking-[-0.02em] text-[var(--landing-ink)]">
                    {title}
                  </h2>
                  <p className="mt-2 text-sm leading-relaxed text-[var(--landing-muted)]">
                    {body}
                  </p>
                </div>
              ))}
            </div>
            <p className="mt-10 text-center text-sm text-[var(--landing-muted)]">
              <Link
                href="/blog/gap-finder"
                className="text-[var(--landing-ink)] underline decoration-[var(--landing-border-2)] underline-offset-4 outline-offset-2 hover:decoration-[var(--landing-accent)] focus-visible:ring-2 focus-visible:ring-[var(--landing-accent)]"
              >
                How Gap Finder picks a corridor
              </Link>
            </p>
          </FadeUp>
        </div>
      </section>

      <MarketingFooter />
    </MarketingShell>
  );
}
