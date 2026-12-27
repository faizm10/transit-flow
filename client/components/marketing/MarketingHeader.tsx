import Link from "next/link";
import { Train } from "lucide-react";
import HeaderUserSection from "./HeaderUserSection";
import { AnimatedThemeToggler } from "@/components/ui/animated-theme-toggler";

const NAV = [
  { label: "Play", href: "/play" },
  { label: "Map", href: "/map" },
  { label: "Alerts", href: "/service-updates" },
  { label: "Blog", href: "/blog" },
] as const;

const link =
  "text-sm text-[var(--landing-muted)] outline-offset-2 transition-colors hover:text-[var(--landing-ink)] focus-visible:ring-2 focus-visible:ring-[var(--landing-accent)]";

export default function MarketingHeader() {
  return (
    <header className="sticky top-0 z-50 border-b border-[var(--landing-border)] bg-[color-mix(in_oklab,var(--landing-bg)_92%,transparent)] backdrop-blur-md">
      <div className="mx-auto flex h-12 max-w-5xl items-center justify-between gap-4 px-5 lg:px-8">
        <div className="flex min-w-0 items-center gap-5 max-sm:gap-2">
          <Link
            href="/"
            className="flex shrink-0 items-center gap-2 font-[family-name:var(--font-hanken)] text-[0.95rem] text-[var(--landing-ink)] outline-offset-2 focus-visible:ring-2 focus-visible:ring-[var(--landing-accent)]"
          >
            <span className="flex h-5 w-5 items-center justify-center bg-[var(--landing-accent)] text-white">
              <Train className="h-3 w-3" aria-hidden />
            </span>
            {/* The narrowest phones only have room for the mark. */}
            <span className="max-[500px]:sr-only">TransitFlow</span>
          </Link>

          <nav className="flex items-center gap-4 max-sm:gap-2" aria-label="Primary">
            {NAV.map(({ label, href }) => (
              <Link key={label} href={href} className={link}>
                {label}
              </Link>
            ))}
          </nav>
        </div>

        <div className="flex shrink-0 items-center gap-3">
          <AnimatedThemeToggler className="inline-flex h-7 w-7 items-center justify-center text-[var(--landing-muted)] transition-colors hover:text-[var(--landing-ink)] [&_svg]:h-3.5 [&_svg]:w-3.5" />
          <HeaderUserSection />
        </div>
      </div>
    </header>
  );
}
