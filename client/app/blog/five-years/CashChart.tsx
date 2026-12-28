"use client";
import { useEffect, useRef, useState } from "react";

type Point = { day: number; cash: number };
export type CashLine = { name: string; color: string; points: Point[] };

const height = 320;
const top = 28;
const bottom = 30;
const left = 46;
const lastDay = 1826;
const ticks = [0, 20, 40, 60];
const years = [2027, 2028, 2029, 2030, 2031, 2032];
const start = Date.UTC(2027, 0, 6);
const y = (cash: number) =>
  top + (1 - cash / 1e6 / 66) * (height - top - bottom);
const money = (cash: number) =>
  (cash < 0 ? "−" : "") + "$" + (Math.abs(cash) / 1e6).toFixed(1) + "M";
const month = (day: number) =>
  new Date(start + (day - 1) * 864e5).toLocaleDateString("en-CA", {
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });

export function CashChart({ lines }: { lines: CashLine[] }) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(672);
  const [active, setActive] = useState<number | null>(null);
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) =>
      setWidth(entry.contentRect.width),
    );
    observer.observe(box.current!);
    return () => observer.disconnect();
  }, []);
  const x = (day: number) =>
    left + ((day - 1) / (lastDay - 1)) * (width - left - 12);
  const days = lines.reduce(
    (longest, l) => (l.points.length > longest.length ? l.points : longest),
    lines[0].points,
  );
  const day = active === null ? null : days[active].day;
  // A closed career has no balance after its last day.
  const at = (line: CashLine) =>
    active === null ? undefined : line.points[active];
  function point(clientX: number) {
    const px = clientX - box.current!.getBoundingClientRect().left;
    let nearest = 0;
    days.forEach((p, i) => {
      if (Math.abs(x(p.day) - px) < Math.abs(x(days[nearest].day) - px))
        nearest = i;
    });
    setActive(nearest);
  }
  const text = "fill-[var(--landing-muted)] text-[12px]";
  return (
    <div>
      <ul className="mb-3 flex flex-wrap gap-x-5 gap-y-1 text-sm">
        {lines.map((l) => (
          <li key={l.name} className="flex items-center gap-2">
            <span
              className="h-0.5 w-4 rounded"
              style={{ background: l.color }}
            />
            {l.name}
          </li>
        ))}
      </ul>
      <div
        ref={box}
        className="relative touch-pan-y outline-offset-4"
        role="slider"
        tabIndex={0}
        aria-label="Average cash over five years. Use the arrow keys to move through the months."
        aria-valuemin={0}
        aria-valuemax={days.length - 1}
        aria-valuenow={active ?? 0}
        aria-valuetext={
          day === null
            ? "January 2027"
            : `${month(day)}: ` +
              lines
                .map((l) => {
                  const p = at(l);
                  return `${l.name} ${p ? money(p.cash) : "bankrupt"}`;
                })
                .join(", ")
        }
        onPointerMove={(e) => point(e.clientX)}
        onPointerDown={(e) => point(e.clientX)}
        onPointerLeave={() => setActive(null)}
        onFocus={() => setActive((i) => i ?? 0)}
        onBlur={() => setActive(null)}
        onKeyDown={(e) => {
          const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
          const target =
            e.key === "Home"
              ? 0
              : e.key === "End"
                ? days.length - 1
                : step && (active ?? 0) + step;
          if (target === undefined) return;
          e.preventDefault();
          setActive(Math.max(0, Math.min(days.length - 1, target)));
        }}
      >
        <svg width="100%" height={height} aria-hidden="true">
          {ticks.map((t) => (
            <g key={t}>
              <line
                x1={left}
                x2={width - 12}
                y1={y(t * 1e6)}
                y2={y(t * 1e6)}
                stroke="var(--landing-border)"
              />
              <text x={0} y={y(t * 1e6) + 4} className={text}>
                {t ? `$${t}M` : "$0"}
              </text>
            </g>
          ))}
          {years.map((value, i) => (
            <text
              key={value}
              x={x(1 + i * 365)}
              y={height - 8}
              textAnchor={i === 0 ? "start" : i === 5 ? "end" : "middle"}
              className={text}
            >
              {value}
            </text>
          ))}
          {day !== null && (
            <line
              x1={x(day)}
              x2={x(day)}
              y1={top}
              y2={height - bottom}
              stroke="var(--landing-border-2)"
            />
          )}
          {lines.map((l) => (
            <polyline
              key={l.name}
              points={l.points.map((p) => `${x(p.day)},${y(p.cash)}`).join(" ")}
              fill="none"
              stroke={l.color}
              strokeWidth={2}
              strokeLinejoin="round"
              strokeLinecap="round"
            />
          ))}
          {lines.map((l) => {
            const p = at(l) ?? l.points.at(-1)!;
            return (
              <circle
                key={l.name}
                cx={x(p.day)}
                cy={y(p.cash)}
                r={4.5}
                fill={l.color}
                stroke="var(--landing-bg)"
                strokeWidth={2}
              />
            );
          })}
          {active === null &&
            lines.map((l) => {
              const p = l.points.at(-1)!;
              const closed = p.cash < 0;
              return (
                <text
                  key={l.name}
                  x={x(p.day) + (closed ? 10 : 0)}
                  y={y(p.cash) - 10}
                  textAnchor={closed ? "start" : "end"}
                  stroke="var(--landing-bg)"
                  strokeWidth={5}
                  paintOrder="stroke"
                  className="fill-[var(--landing-ink)] text-[13px] font-semibold"
                >
                  {closed ? "Bankrupt, May 2028" : money(p.cash)}
                </text>
              );
            })}
        </svg>
        {day !== null && (
          <div
            className="pointer-events-none absolute top-0 w-52 rounded-md border border-[var(--landing-border-2)] bg-[var(--landing-elevated)] p-3 text-[13px] leading-snug shadow-sm"
            style={{
              left: Math.max(
                0,
                x(day) > width / 2 ? x(day) - 220 : x(day) + 12,
              ),
            }}
          >
            <div className="mb-1 text-[var(--landing-muted)]">{month(day)}</div>
            {lines.map((l) => {
              const p = at(l);
              return (
                <div key={l.name} className="flex items-center gap-2">
                  <span
                    className="h-0.5 w-3 flex-none"
                    style={{ background: l.color }}
                  />
                  <strong>{p ? money(p.cash) : "Bankrupt"}</strong>
                  <span className="text-[var(--landing-muted)]">{l.name}</span>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
