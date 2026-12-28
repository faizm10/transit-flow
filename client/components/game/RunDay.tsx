"use client";
import {
  FastForward,
  Rewind,
  Pause,
  Play,
  Volume2,
  VolumeX,
} from "lucide-react";
import { palette } from "@/lib/game/lines";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  finish,
  paidResponse,
  prepareDay,
  startDay,
  endDay,
} from "@/lib/game/career";
import { dayType, dateLabel } from "@/lib/game/calendar";
import { scheduledFleet } from "@/lib/game/weekday";
import { formatSimTime } from "@/lib/simulation";
import { Conditions } from "@/components/overlays/Conditions";
import { useTransitSound } from "@/hooks/useTransitSound";
import { Tutorial } from "./Tutorial";
import Network from "./Network";
import { useShell } from "@/components/map/shellContext";
import { useStreetMap, useWeekday } from "./CareerMap";
import { showVehicles } from "./mapLayers";
import type { GameProps } from "./Plan";
import { Money } from "./Money";

export function RunDay({ game: g, update }: GameProps) {
  const surface = useStreetMap();
  const { setCollapsed } = useShell();
  useEffect(
    () => () => {
      if (surface?.map.getCanvas()?.isConnected)
        showVehicles(surface.map, [], []);
    },
    [surface],
  );
  const day = useWeekday();
  const go = useMemo(() => (day ? scheduledFleet(day) : null), [day]);
  const runs = useMemo(() => prepareDay(g), [g]);
  const { decisions } = runs;
  const at = useRef(decisions[g.actions.length - 1]?.time ?? startDay);
  const [time, setTime] = useState(at.current);
  const speeds = [60, 180, 360, 900];
  const [rate, setRate] = useState(2);
  const speed = speeds[rate];
  const [paused, pause] = useState(false);
  const choice = decisions[g.actions.length];
  const route = choice && g.lines[choice.target];
  const waiting = choice && time >= choice.time;
  const response = useRef<HTMLElement>(null);
  useEffect(() => {
    if (waiting) {
      response.current?.focus({ preventScroll: true });
      response.current?.scrollIntoView({ block: "nearest" });
    }
  }, [waiting]);
  const sound = useTransitSound();
  const stopAt = choice?.time ?? endDay;
  const sounds = useRef(sound);
  const lastBoard = useRef(0);
  useEffect(() => {
    sounds.current = sound;
  });
  useEffect(() => {
    let last = performance.now(),
      published = 0,
      painted = 0,
      frame = 0;
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    function tick(now: number) {
      if (!paused)
        at.current = Math.min(
          stopAt,
          at.current + (Math.max(0, now - last) * speed) / 1000,
        );
      last = now;
      const t = at.current;
      runs.advance(t);
      if (now - painted > (reduced ? 750 : 32) || t >= stopAt) {
        if (surface)
          showVehicles(
            surface.map,
            runs.day.flatMap((r) => r.engine.vehicles(t)),
            go?.(t) ?? [],
          );
        painted = now;
      }
      if (t >= stopAt || now - published >= 250) {
        setTime(t);
        published = now;
        const boards = runs.day.reduce(
          (n, r) => n + r.engine.results().boardings,
          0,
        );
        if (boards > lastBoard.current + 8) {
          sounds.current.play("board");
          lastBoard.current = boards;
        }
      }
      // Decisions and results need the panel.
      if (t >= stopAt) setCollapsed(false);
      if (t >= endDay) {
        sounds.current.play("milestone");
        update(finish(g, runs));
        return;
      }
      if (t >= stopAt) {
        sounds.current.play("alert");
        return;
      }
      if (!paused) frame = requestAnimationFrame(tick);
    }
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [go, g, runs, stopAt, speed, paused, update, surface, setCollapsed]);
  const events = runs.day.flatMap((r) =>
    r.engine.incidents.filter(
      (e) => time >= e.start && time < e.start + e.duration,
    ),
  );
  return (
    <>
      <Network lines={g.lines} />
      <div className="sky">
        <Conditions time={time} events={events} />
      </div>
      <div className="playback" role="group" aria-label="Playback">
        <time>{formatSimTime(time)}</time>
        <button
          aria-label={paused ? "Resume" : "Pause"}
          title={paused ? "Resume" : "Pause"}
          disabled={!!waiting}
          onClick={() => pause(!paused)}
        >
          {paused ? (
            <Play size={15} fill="currentColor" />
          ) : (
            <Pause size={15} fill="currentColor" />
          )}
        </button>
        <button
          aria-label="Slower"
          title="Slower"
          disabled={rate === 0}
          onClick={() => setRate(rate - 1)}
        >
          <Rewind size={16} />
        </button>
        <span>{speed}×</span>
        <button
          aria-label="Faster"
          title="Faster"
          disabled={rate === speeds.length - 1}
          onClick={() => setRate(rate + 1)}
        >
          <FastForward size={16} />
        </button>
        <button
          aria-label={sound.enabled ? "Sound on" : "Sound off"}
          title="Toggle sound"
          aria-pressed={sound.enabled}
          onClick={sound.toggle}
        >
          {sound.enabled ? <Volume2 size={16} /> : <VolumeX size={16} />}
        </button>
        <progress
          value={time - startDay}
          max={endDay - startDay}
          aria-label="Day progress"
        />
      </div>
      <section className="desk">
        <div className="scroll">
          <div className="eyebrow">Day {g.day} / Operations</div>
          <h1>{dateLabel(g.day)}</h1>
          {waiting && (
            <section
              className="request"
              ref={response}
              tabIndex={-1}
              aria-label="Incident response"
              role="region"
            >
              <h2>
                {choice.issue} · {route.name}
              </h2>
              <p>
                {route.stops[0].name} ·{" "}
                {Math.round(
                  (events.find((e) => e.cause === choice.issue)?.delay ?? 0) /
                    60,
                )}{" "}
                min delay. Respond to reduce the hold to two minutes.
              </p>
              <Money
                caption="One-time response"
                amount={choice.price}
                items={[
                  choice.action === "Dispatch a spare" ? "spare" : "response",
                ]}
              />
              <div className="fieldrow">
                <button
                  className="primary"
                  onClick={() =>
                    update({ ...g, actions: [...g.actions, true] })
                  }
                >
                  {choice.action}
                </button>
                <button
                  className="plain"
                  onClick={() =>
                    update({ ...g, actions: [...g.actions, false] })
                  }
                >
                  Accept delay
                </button>
              </div>
            </section>
          )}
          {!waiting && choice && (
            <p>Next decision at {formatSimTime(choice.time)}</p>
          )}
          {!waiting && <Tutorial game={g} update={update} />}
          <h2>Passenger activity</h2>
          {dayType(g.day) === "weekday" &&
            ((time >= 7 * 3600 && time < 10 * 3600) ||
              (time >= 16 * 3600 && time < 19 * 3600)) && (
              <p className="request">
                {time < 12 * 3600 ? "Morning" : "Evening"} rush · Slower roads
                and more riders.
              </p>
            )}
          {runs.day.map(({ line, engine }, i) => {
            const r = engine.results();
            const vehicles = engine.vehicles(time);
            const capacity = vehicles.reduce((n, v) => n + v.capacity, 0);
            const load = capacity ? r.riding / capacity : 0;
            const late = Math.max(0, ...vehicles.map((v) => v.delay));
            return (
              <div className="opportunity" key={line.id}>
                <b>
                  {i + 1} · {line.name}
                </b>
                <div className="fieldrow">
                  {vehicles.length} running · {r.waiting} waiting{" "}
                  <b>{r.riding} aboard</b>
                </div>
                <div
                  className="capacity"
                  role="meter"
                  aria-label={line.name + " current load"}
                  aria-valuenow={Math.round(load * 100)}
                >
                  <span
                    style={{
                      width: load * 100 + "%",
                      background:
                        load > 0.85
                          ? "var(--plot)"
                          : palette[i % palette.length],
                    }}
                  />
                </div>
                <p>
                  {r.completed} trips completed · {r.leftBehind} left behind
                </p>
                <p>
                  {r.averageWait.toFixed(1)} min average wait ·{" "}
                  {late >= 60
                    ? Math.round(late / 60) + " min max delay"
                    : vehicles.length
                      ? "On schedule"
                      : "Between trips"}
                </p>
                <p>
                  {Math.round(r.peak * 100)}% peak load ·{" "}
                  {r.finished
                    ? Math.round(r.onTimePct) + "% on time"
                    : "First arrivals pending"}
                </p>
              </div>
            );
          })}
          {day && (
            <p>
              Grey vehicles follow the GO timetable. Only your lines count
              toward your budget.
            </p>
          )}
        </div>
        <footer>
          <div className="fieldrow">
            Incident costs{" "}
            <Money
              caption="Responses"
              amount={paidResponse(g)}
              items={["spare", "response"]}
            />
          </div>
          <button
            className="primary wide"
            onClick={() => {
              sound.play("milestone");
              update(finish(g, runs));
            }}
          >
            Skip day
          </button>
          <p>
            Finish today and accept remaining delays. Tomorrow starts after the
            report.
          </p>
        </footer>
      </section>
    </>
  );
}
