import type { Metadata } from "next";
import Link from "next/link";
import { Eyebrow, SpecMeta } from "@/components/marketing/spec";

const SITE_URL =
  process.env.NEXT_PUBLIC_SITE_URL ?? "https://transit-flow-two.vercel.app";

export const metadata: Metadata = {
  title: "Blog",
  description:
    "Notes on how TransitFlow works and where it's going. Network analysis, route design, and the ideas behind the tool.",
  alternates: { canonical: `${SITE_URL}/blog` },
  openGraph: {
    title: "Blog — TransitFlow",
    description: "Notes on how TransitFlow works and where it's going.",
    url: `${SITE_URL}/blog`,
  },
};

export const POSTS = [
  {
    slug: "five-years",
    title: "How long does it take to earn a train?",
    date: "27.12.26",
    readingTime: "4 min",
    tag: "Simulation",
    excerpt:
      "We ran career mode from 2027 to 2032. One plan earned a train, then we added the TTC and it went bankrupt.",
  },
  {
    slug: "gap-finder",
    title: "Where should the next route go?",
    date: "27.12.26",
    readingTime: "2 min",
    tag: "Product",
    excerpt:
      "Five bus proposals from 32 candidates, with scheduled GO journeys and estimated savings.",
  },
] as const;

export default function BlogIndex() {
  return (
    <main className="mx-auto max-w-3xl flex-1 px-5 pb-32 pt-20 lg:px-8">
      <header className="mb-14 flex flex-col gap-4">
        <Eyebrow>Blog</Eyebrow>
        <h1 className="font-[family-name:var(--font-hanken)] text-[2.5rem] font-normal leading-[1.05] tracking-[-0.025em] text-[var(--landing-ink)]">
          Notes from the build
        </h1>
        <p className="max-w-xl text-[var(--landing-muted)]">
          How TransitFlow works under the hood, and where it&apos;s headed next.
        </p>
      </header>

      <div className="tf-spotlight border-t border-[var(--landing-border)]">
        {POSTS.map((post) => (
          <Link key={post.slug} href={`/blog/${post.slug}`} className="group">
            <SpecMeta
              className="mb-2 block"
              items={[post.date, post.tag, post.readingTime]}
            />
            <h2 className="font-[family-name:var(--font-hanken)] text-[1.6rem] font-normal leading-tight tracking-[-0.02em] text-[var(--landing-ink)] transition-colors group-hover:text-[var(--landing-accent)]">
              {post.title}
            </h2>
            <p className="mt-1.5 max-w-2xl text-[0.9375rem] text-[var(--landing-muted)]">
              {post.excerpt}
            </p>
          </Link>
        ))}
      </div>
    </main>
  );
}
