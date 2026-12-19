import Link from "next/link";
import BugReportButton from "@/components/BugReportButton";

const GITHUB_URL = "https://github.com/faizm10/transit-flow";

const link =
  "text-sm text-[var(--landing-muted)] outline-offset-2 transition-colors hover:text-[var(--landing-ink)] focus-visible:ring-2 focus-visible:ring-[var(--landing-accent)]";

export default function MarketingFooter() {
  return (
    <footer className="border-t border-[var(--landing-border)]">
      <div className="mx-auto flex max-w-5xl flex-col gap-2 px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:gap-6 lg:px-8">
        <span className="font-[family-name:var(--font-hanken)] text-sm text-[var(--landing-faint)]">
          TransitFlow
        </span>

        <nav className="flex flex-wrap items-center gap-x-4 gap-y-2" aria-label="Footer">
          <Link href="/about" className={link}>
            About
          </Link>
          <Link href="/community" className={link}>
            Community
          </Link>
          <a href={GITHUB_URL} target="_blank" rel="noopener noreferrer" className={link}>
            GitHub
          </a>
          <BugReportButton variant="nav" />
        </nav>
      </div>
    </footer>
  );
}
