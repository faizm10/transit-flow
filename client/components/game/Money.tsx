"use client";
import { useRef } from "react";
import { costs, type CostKey, cpiSource } from "@/lib/game/costs";
export const currency = (amount: number) =>
  amount.toLocaleString("en-CA", {
    style: "currency",
    currency: "CAD",
    minimumFractionDigits: amount % 1 ? 2 : 0,
    maximumFractionDigits: 2,
  });
export const short = (n: number) =>
  Math.abs(n) < 1e6
    ? currency(n)
    : (n < 0 ? "−" : "") + "$" + (Math.abs(n) / 1e6).toFixed(2) + "M";
export function Money({
  amount,
  caption,
  items = [],
  detail,
  full = false,
}: {
  amount: number;
  caption: string;
  items?: CostKey[];
  detail?: string;
  full?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  return (
    <>
      <button
        type="button"
        className="amount"
        title={caption + " · Details"}
        onClick={() => ref.current?.showModal()}
      >
        {full ? currency(amount) : short(amount)}
      </button>
      <dialog ref={ref} aria-label={caption}>
        <form method="dialog">
          <button className="plain" aria-label="Close breakdown">
            Close ×
          </button>
        </form>
        <div className="eyebrow">2026 CAD · {caption}</div>
        <h2>{currency(amount)}</h2>
        <p>{detail}</p>
        {items.map((key) => {
          const c = costs[key];
          return (
            <div className="source" key={key}>
              <b>{c.description}</b>
              <p>
                {currency(c.value)} · {c.unit} · {c.confidence} confidence
              </p>
              {c.range && (
                <p>Estimated range {c.range.map(currency).join(" – ")}</p>
              )}
              <a target="_blank" rel="noreferrer" href={c.source}>
                Source or assumption ↗
              </a>
              {"original" in c && (
                <>
                  {" "}
                  ·{" "}
                  <a target="_blank" rel="noreferrer" href={cpiSource}>
                    CPI from {c.originalYear} ↗
                  </a>
                </>
              )}
            </div>
          );
        })}
        <a
          className="source"
          href="https://github.com/faizm10/transit-flow/blob/main/docs/research/game-economy.md"
          target="_blank"
          rel="noreferrer"
        >
          Game rules and budget calculations ↗
        </a>
      </dialog>
    </>
  );
}
