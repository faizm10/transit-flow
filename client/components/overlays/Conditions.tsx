"use client";
import type { Incident } from "@/lib/operations";
import styles from "./conditions.module.css";

export function Conditions({
  time,
  events,
}: {
  time: number;
  events: Incident[];
}) {
  const hour = (time / 3600) % 24;
  const night = Math.min(1, Math.max(0, (8 - hour) / 3, (hour - 17) / 3));
  const weather = events.find((e) => e.cause === "Snow" || e.cause === "Rain");
  return (
    <div
      aria-hidden
      className="pointer-events-none absolute inset-0 z-10 overflow-hidden"
    >
      <div
        className="absolute inset-0"
        style={{ backgroundColor: `rgba(12,26,69,${night * 0.39})` }}
      />
      <div
        className="absolute inset-0"
        style={{
          backgroundColor: `rgba(255,155,60,${Math.sin(night * Math.PI) * 0.13})`,
        }}
      />
      {weather && (
        <div className={weather.cause === "Snow" ? styles.snow : styles.rain} />
      )}
    </div>
  );
}
