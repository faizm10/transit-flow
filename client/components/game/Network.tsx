"use client";
import { memo, useEffect, useState, type RefObject } from "react";
import type { GapEndpoint } from "@/lib/networkGaps";
import { busStops, geometry, opportunities, palette } from "@/lib/game/lines";
import type { Service } from "@/lib/game/economy";
import type { LiveVehicle } from "@/lib/operations";
import type { SimulationData } from "@/lib/simulation";

const x = (lon: number) => (lon + 80.15) * 805;
const y = (lat: number) => (44.125 - lat) * 800;
const point = (s: { lat: number; lon: number }) =>
  [x(s.lon), y(s.lat)].join(",");
const tracks = [
  "619,384 589,392 525,407 486,427 453,455 416,489 377,536 344,567 313,596 274,627 237,649 228,687 314,707",
  "619,384 684,351 721,326 739,308 766,296 821,276 858,235 892,222 976,208 1018,203",
  "479,7 559,38 556,52 556,99 502,164 518,212 524,229 541,297 619,384",
  "619,384 494,390 461,414 424,434 388,446 355,440 319,422 291,427 228,481",
  "619,384 563,374 534,350 512,340 472,335 412,336 371,338 312,350 264,360 186,376 93,393 -78,465",
  "619,384 714,314 697,271 683,241 673,219 693,201 714,194 725,123 735,108",
  "606,119 605,147 583,201 585,229 627,265 633,288 619,384",
];
const labels = [
  [214, 736, "HAMILTON"],
  [233, 309, "BRAMPTON"],
  [759, 168, "MARKHAM"],
  [373, 505, "MISSISSAUGA"],
  [641, 371, "TORONTO"],
  [490, 186, "VAUGHAN"],
  [168, 515, "MILTON"],
  [572, 49, "NEWMARKET"],
  [123, 350, "GEORGETOWN"],
] as const;
const coast =
  "M -5000 -5000 H5000 V200 L940 254 871 274 826 311 787 306 723 368 682 389 636 413 590 415 558 409 512 432 461 485 421 520 398 541 353 596 307 639 299 655 310 670 466 721 790 802 5000 1500 V5000 H-5000 Z";
const Base = memo(function Base() {
  return (
    <>
      <defs>
        <pattern
          id="squares"
          width="42"
          height="42"
          patternUnits="userSpaceOnUse"
        >
          <path
            d="M0 42V0H42"
            stroke="currentColor"
            fill="none"
            opacity=".09"
          />
        </pattern>
        <pattern
          id="streets"
          width="126"
          height="84"
          patternTransform="rotate(-31)"
          patternUnits="userSpaceOnUse"
        >
          <path
            d="M0 84V0H126M42 0V84M84 0V84M0 42H126"
            stroke="var(--road)"
            strokeWidth="2"
            fill="none"
          />
          <path
            d="M21 0V84M63 0V84M105 0V84M0 21H126M0 63H126"
            stroke="var(--road)"
            fill="none"
          />
        </pattern>
        <clipPath id="land">
          <path d={coast} />
        </clipPath>
      </defs>
      <path
        d={coast}
        fill="var(--land)"
        stroke="var(--shore)"
        strokeWidth="6"
      />
      <g clipPath="url(#land)">
        <path
          d="M-50 -50H320L289 100 163 233 101 368 55 501 223 622 139 780H-50ZM370 -30 L441 131 396 229 552 117 820 90 950 128V-30Z"
          fill="var(--park)"
        />
        <rect
          x="-100"
          y="-100"
          width="1300"
          height="1100"
          fill="url(#streets)"
        />
        <path
          d="M80 544 Q270 442 392 362 T658 293L970 270M247 686L267 610 368 471Q423 418 480 415L790 384M285 660L342 476 358 345 484 249 822 220"
          stroke="var(--road)"
          strokeWidth="9"
          fill="none"
        />
      </g>
      <rect x="-100" y="-100" width="1300" height="1100" fill="url(#squares)" />
      <text
        x="669"
        y="590"
        fill="var(--sea-ink)"
        fontSize="18"
        letterSpacing="5"
        textAnchor="middle"
        transform="rotate(-20 669 590)"
      >
        LAKE ONTARIO
      </text>
      {tracks.map((track) => (
        <g
          key={track}
          stroke="var(--track)"
          strokeWidth="2.5"
          fill="var(--land)"
        >
          <polyline points={track} fill="none" />
          {track.split(" ").map((pair) => {
            const [cx, cy] = pair.split(",");
            return <circle key={pair} cx={cx} cy={cy} r="4" />;
          })}
        </g>
      ))}
      {labels.map(([cx, cy, name]) => (
        <text key={name} x={cx} y={cy} className="town">
          {name}
        </text>
      ))}
    </>
  );
});
function path(line: Service) {
  return geometry(line)
    .map(([lon, lat]) => x(lon) + "," + y(lat))
    .join(" ");
}
interface NetworkProps {
  lines: Service[];
  preview?: Service;
  intro?: boolean;
  drawing?: boolean;
  picks?: GapEndpoint[];
  onStop?: (stop: GapEndpoint) => void;
  layer?: RefObject<SVGGElement | null>;
  background?: RefObject<SVGGElement | null>;
}
export default function Network({
  lines,
  preview,
  intro,
  drawing,
  picks = [],
  onStop,
  layer,
  background,
}: NetworkProps) {
  const [small, setSmall] = useState(false);
  useEffect(() => {
    const screen = matchMedia("(max-width: 800px)");
    const resize = () => setSmall(screen.matches);
    resize();
    screen.addEventListener("change", resize);
    return () => screen.removeEventListener("change", resize);
  }, []);
  const [zoom, setZoom] = useState<number | null>(null);
  const [center, setCenter] = useState([465, 399]);
  let width = 980 / (zoom ?? 1),
    height = 794 / (zoom ?? 1);
  let [cx, cy] = center;
  // A route overview keeps three stop names legible on shallow phone maps.
  // Manual zoom and reset always take precedence.
  if (small && preview && zoom === null && !drawing) {
    const xs = preview.stops.map((s) => x(s.lon)),
      ys = preview.stops.map((s) => y(s.lat));
    cx = (Math.min(...xs) + Math.max(...xs)) / 2;
    cy = (Math.min(...ys) + Math.max(...ys)) / 2;
    width = Math.max(...xs) - Math.min(...xs) + 255;
    height = Math.max(...ys) - Math.min(...ys) + 160;
  }
  const visible = intro ? opportunities : lines;
  const marked = new Set(
    [...visible, ...(preview ? [preview] : [])].flatMap((s) =>
      s.stops.map((p) => p.code),
    ),
  );
  return (
    <div className="network">
      <svg
        viewBox={`${cx - width / 2} ${cy - height / 2} ${width} ${height}`}
        aria-label="Greater Toronto and Hamilton transit diagram"
      >
        <Base />
        <g ref={background} fill="var(--track)" />
        {visible.map((line, i) => (
          <g key={line.id}>
            <polyline
              points={path(line)}
              fill="none"
              stroke="var(--landing-bg)"
              strokeWidth="12"
            />
            <polyline
              points={path(line)}
              fill="none"
              stroke={palette[i % palette.length]}
              strokeWidth="8"
              strokeLinejoin="round"
              strokeLinecap="round"
            />
            {line.stops.map((p) => (
              <circle
                key={p.code}
                cx={x(p.lon)}
                cy={y(p.lat)}
                r="7"
                fill="#fff"
                stroke={palette[i % palette.length]}
                strokeWidth="4"
              />
            ))}
          </g>
        ))}
        {preview && (
          <polyline
            points={path(preview)}
            fill="none"
            stroke="var(--landing-accent)"
            strokeWidth="6"
            strokeDasharray="12 6"
          />
        )}
        {picks.length > 0 && (
          <polyline
            points={picks.map(point).join(" ")}
            fill="none"
            stroke="var(--landing-ink)"
            strokeWidth="5"
          />
        )}
        {!intro &&
          busStops.map((stop) => {
            const index = picks.indexOf(stop);
            const active = marked.has(stop.code) || index >= 0;
            return (
              <g
                key={stop.code}
                transform={`translate(${point(stop)})`}
                role={drawing ? "button" : undefined}
                aria-pressed={drawing ? index >= 0 : undefined}
                aria-label={stop.name}
                tabIndex={drawing ? 0 : undefined}
                onClick={() => onStop?.(stop)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    onStop?.(stop);
                  }
                }}
              >
                <title>{stop.name}</title>
                {drawing && <circle r="19" fill="transparent" />}
                {(drawing ||
                  preview?.stops.some((s) => s.code === stop.code)) && (
                  <circle
                    r={index >= 0 ? 15 : 9}
                    fill={
                      index >= 0 ? "var(--landing-ink)" : "var(--landing-bg)"
                    }
                    stroke="var(--landing-ink)"
                    strokeWidth="3"
                  />
                )}
                {index >= 0 && (
                  <text
                    textAnchor="middle"
                    fill="var(--landing-bg)"
                    dy="6"
                    fontSize="18"
                  >
                    {index + 1}
                  </text>
                )}
                {active && preview?.stops.some((s) => s.code === stop.code) && (
                  <text className="place" dy="-16" textAnchor="middle">
                    {stop.name.replace(
                      / GO Bus| Bus Terminal| Transitway Station| @.*/g,
                      "",
                    )}
                  </text>
                )}
              </g>
            );
          })}
        <g ref={layer} />
      </svg>
      {!intro && (
        <div
          className={
            (zoom ?? 1) > 1 ? "diagram-tools expanded" : "diagram-tools"
          }
          aria-label="Map controls"
        >
          <button
            aria-label="Zoom in"
            onClick={() => {
              setCenter([cx, cy]);
              setZoom(
                Math.min(
                  4,
                  (zoom ?? Math.min(980 / width, 794 / height)) + 0.5,
                ),
              );
            }}
          >
            +
          </button>
          <button
            aria-label="Reset diagram"
            onClick={() => {
              setCenter([465, 399]);
              setZoom(1);
            }}
          >
            ↺
          </button>
          <button
            aria-label="Zoom out"
            onClick={() => {
              const next = Math.max(
                1,
                (zoom ?? Math.min(980 / width, 794 / height)) - 0.5,
              );
              setCenter(next === 1 ? [465, 399] : [cx, cy]);
              setZoom(next);
            }}
          >
            −
          </button>
          {(zoom ?? 1) > 1 &&
            [
              [-1, 0, "West", "←"],
              [1, 0, "East", "→"],
              [0, -1, "North", "↑"],
              [0, 1, "South", "↓"],
            ].map(([dx, dy, label, icon]) => (
              <button
                key={label}
                aria-label={String(label)}
                onClick={() =>
                  setCenter(([cx, cy]) => [
                    Math.min(790, Math.max(170, cx + Number(dx) * 120)),
                    Math.min(700, Math.max(80, cy + Number(dy) * 120)),
                  ])
                }
              >
                {icon}
              </button>
            ))}
        </div>
      )}
      <span className="map-note">
        <span>GO rail · Schematic · </span>
        <a
          href="https://www.openstreetmap.org/copyright"
          target="_blank"
          rel="noreferrer"
        >
          © OpenStreetMap
        </a>
      </span>
    </div>
  );
}

export function useBackgroundRail() {
  const [trips, setTrips] = useState<SimulationData["trips"]>([]);
  useEffect(() => {
    const abort = new AbortController();
    fetch("/api/simulation?date=2027-01-06&start=00:00", {
      signal: abort.signal,
    })
      .then((r) => r.json())
      .then((d: SimulationData) => {
        if (Array.isArray(d.trips)) setTrips(d.trips);
      })
      .catch(() => {});
    return () => abort.abort();
  }, []);
  return trips;
}

export function moveMarkers(
  layer: SVGGElement | null,
  vehicles: LiveVehicle[],
  go = false,
) {
  if (!layer) return;
  while (layer.childElementCount > vehicles.length) layer.lastChild?.remove();
  for (let i = 0; i < vehicles.length; i++) {
    const v = vehicles[i];
    let marker = layer.children[i];
    if (!marker) {
      marker = document.createElementNS("http://www.w3.org/2000/svg", "rect");
      marker.setAttribute("x", go ? "-3" : "-8");
      marker.setAttribute("y", go ? "-7" : "-14");
      marker.setAttribute("width", go ? "6" : "16");
      marker.setAttribute("height", go ? "14" : "28");
      marker.setAttribute("rx", "4");
      marker.setAttribute("stroke", "white");
      marker.setAttribute("stroke-width", go ? "1" : "3");
      layer.appendChild(marker);
    }
    if (!go) marker.setAttribute("fill", v.color);
    marker.setAttribute(
      "transform",
      `translate(${x(v.pos[0])} ${y(v.pos[1])}) rotate(${v.bearing})`,
    );
  }
}
