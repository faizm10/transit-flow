"use client";
import type { Map as MapboxMap } from "mapbox-gl";
import { useEffect, useRef, useState } from "react";
import type { useSimulation } from "@/hooks/useSimulation";
import { useTransitSound } from "@/hooks/useTransitSound";
import { formatSimTime } from "@/lib/simulation";
import { drawCrowds } from "@/lib/vehicleLayers";

export function Dispatch({
  sim,
  map,
  time,
  selected,
  select,
}: {
  sim: ReturnType<typeof useSimulation>;
  map: MapboxMap | null;
  time: number;
  selected: string | null;
  select: (id: string | null) => void;
}) {
  const [follow, setFollow] = useState<string | null>(null);
  const { positions, engine } = sim.clock;
  const current = positions.find((v) => v.tripId === selected);
  const totals = engine.results();
  const events = engine.incidents.filter(
    (e) => time >= e.start && time < e.start + e.duration,
  );
  const recent = events.at(-1);
  const next = engine.incidents.find((e) => e.start > time);
  const event = recent ?? next;
  const sound = useTransitSound();
  const prev = useRef(totals);
  const lastSound = useRef(0);
  const [reaction, setReaction] = useState("");
  const lastEvent = useRef(recent);
  useEffect(() => {
    drawCrowds(map, engine, time);
    const old = prev.current;
    const now = performance.now();
    if (sim.playing && sim.live) {
      if (recent && recent !== lastEvent.current) sound.play("alert");
      else if (
        Math.floor(totals.completed / 10000) > Math.floor(old.completed / 10000)
      )
        sound.play("milestone");
      else if (
        totals.boardings > old.boardings &&
        now - lastSound.current > 5000
      ) {
        sound.play("board");
        lastSound.current = now;
      }
      if (totals.leftBehind > old.leftBehind)
        setReaction("“That one was full. I’ll wait for the next.”");
      else if (totals.gaveUp > old.gaveUp)
        setReaction("“I’ve been here too long. I’m heading home.”");
      else if (totals.completed && !old.completed)
        setReaction("“That’s my stop!”");
    }
    prev.current = totals;
    lastEvent.current = recent;
  }, [time, sim.live, sim.playing, engine, map]);
  useEffect(() => {
    if (reaction) {
      const timer = setTimeout(() => setReaction(""), 4000);
      return () => clearTimeout(timer);
    }
  }, [reaction]);
  useEffect(() => () => drawCrowds(map), [map]);
  useEffect(() => {
    if (follow && current?.tripId === follow) {
      const options = {
        center: current.pos,
        zoom: Math.max(map?.getZoom() ?? 0, 11),
      };
      if (matchMedia("(prefers-reduced-motion: reduce)").matches)
        map?.jumpTo(options);
      else map?.easeTo({ ...options, duration: 250, easing: (t) => t });
    } else if (follow) setFollow(null);
  }, [time, current, follow, map]);
  return (
    <div className="space-y-1 pt-1 text-xs text-[var(--landing-ink)]">
      <div className="flex gap-2">
        <select
          aria-label="Inspect vehicle"
          value={current?.tripId ?? ""}
          className="h-9 min-w-0 flex-1 rounded-md border border-[var(--landing-border)] bg-[var(--landing-wash)] px-2"
          onChange={(e) => select(e.target.value || null)}
        >
          <option value="">Inspect vehicle · {positions.length} active</option>
          {positions.map((v) => (
            <option key={v.tripId} value={v.tripId}>
              {v.routeName} → {v.destination} · {v.startTime}
            </option>
          ))}
        </select>
        <button
          type="button"
          className="rounded-md border border-[var(--landing-border)] px-3"
          aria-pressed={sound.enabled}
          onClick={sound.toggle}
        >
          Sound {sound.enabled ? "on" : "off"}
        </button>
      </div>
      {current && (
        <div className="flex items-center justify-between gap-2 rounded-md bg-[var(--landing-wash)] px-2 py-1">
          <div>
            Next · {current.nextStopName} in{" "}
            {Math.ceil(current.secsToNextStop / 60)} min
            <br />
            {sim.live && (
              <>
                Modelled {current.load}/{current.capacity} aboard ·{" "}
                {Math.max(0, current.load - current.seats)} standing ·{" "}
              </>
            )}
            {current.delay
              ? Math.ceil(current.delay / 60) + " min late"
              : "On time"}
          </div>
          <button
            type="button"
            className="min-h-9 shrink-0 px-1 underline"
            aria-pressed={!!follow}
            onClick={() => setFollow(follow ? null : current.tripId)}
          >
            {follow ? "Stop following" : "Follow vehicle"}
          </button>
        </div>
      )}
      {event && (
        <button
          type="button"
          className="min-h-8 w-full rounded-md border-l-2 border-[var(--landing-amber)] bg-[var(--landing-wash)] px-2 text-left"
          onClick={() => {
            setFollow(null);
            const center: [number, number] = [event.stop.lon, event.stop.lat];
            if (matchMedia("(prefers-reduced-motion: reduce)").matches)
              map?.jumpTo({ center, zoom: 11 });
            else map?.flyTo({ center, zoom: 11 });
          }}
        >
          {recent ? "Now" : formatSimTime(event.start)} · {event.cause} at{" "}
          {event.stop.stop_name} · {event.route}{" "}
          {event.delay ? "+" + event.delay / 60 + " min" : "×3 arrivals"} ↗
        </button>
      )}
      {sim.live && reaction && (
        <p className="italic text-[var(--landing-muted)]">{reaction}</p>
      )}
    </div>
  );
}
