import { ButtonLink } from "@/components/ui/button";
import type { ReactNode } from "react";

/**
 * "Spec Sheet" primitives for the marketing pages. Styles live in globals.css
 * under `.tf-*`.
 */

/** Slash-delimited monospace metadata: `/ 09.10.26 / Product / 6 min`. */
export function SpecMeta({
  items,
  className = "",
}: {
  items: (string | null | undefined | false)[];
  className?: string;
}) {
  const parts = items.filter(Boolean) as string[];
  return (
    <span className={`tf-meta ${className}`}>
      {parts.map((p, i) => (
        <span key={i}>
          <span className="sl">/</span>
          {p}
          {i < parts.length - 1 ? " " : ""}
        </span>
      ))}
    </span>
  );
}

/** Corner-bracket section label. */
export function Eyebrow({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <span className={`tf-eyebrow ${className}`}>
      <i />
      {children}
    </span>
  );
}

/** TransitFlow's branded navigation button. */
export function CornerButton({ children, href, solid = false, target, className = "" }: {
  children: ReactNode; href: string; solid?: boolean; target?: string; className?: string;
}) {
  return (
    <ButtonLink
      href={href}
      target={target}
      rel={target === "_blank" ? "noopener noreferrer" : undefined}
      variant={solid ? "default" : "outline"}
      className={`tf-btn ${solid ? "tf-btn--solid" : ""} ${className}`}
    >
      {children}
    </ButtonLink>
  );
}
