import type { Metadata } from "next";
import MarketingShell from "@/components/marketing/MarketingShell";
import MarketingHeader from "@/components/marketing/MarketingHeader";
import MarketingFooter from "@/components/marketing/MarketingFooter";
import { FeedCompare } from "@/components/compare/FeedCompare";

const description =
  "See what changed between two GO Transit schedules, or any two GTFS feeds: new and discontinued routes, added and removed trips, and stop changes.";

export const metadata: Metadata = {
  title: "What Changed",
  description,
  alternates: { canonical: "/compare" },
  openGraph: { title: "What changed in the schedule", description, url: "/compare" },
};

export default function ComparePage() {
  return (
    <MarketingShell>
      <MarketingHeader />
      <main className="mx-auto w-full max-w-3xl flex-1 px-5 pb-28 pt-14 lg:px-8">
        <h1 className="mb-8 font-[family-name:var(--font-hanken)] text-[2.5rem] font-normal leading-[1.05] tracking-[-0.025em] text-[var(--landing-ink)]">
          What changed
        </h1>
        <FeedCompare />
      </main>
      <MarketingFooter />
    </MarketingShell>
  );
}
