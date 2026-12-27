"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  decisions,
  finish,
  paidResponse,
  prepareDay,
  startDay,
  endDay,
} from "@/lib/game/career";
import { createOperations } from "@/lib/operations";
import { formatSimTime } from "@/lib/simulation";
import { Conditions } from "@/components/overlays/Conditions";
import { useTransitSound } from "@/hooks/useTransitSound";
import { Tutorial } from "./Tutorial";
import Network from "./Network";
import { useStreetMap, useBackgroundRail } from "./CareerMap";
import { showVehicles } from "./mapLayers";
import type { GameProps } from "./Plan";
import { Money } from "./Money";

export function RunDay({ game: g, update }: GameProps) {
  const surface = useStreetMap();
  useEffect(
    () => () => {
      if (surface?.map.getCanvas().isConnected)
        showVehicles(surface.map, [], []);
    },
    [surface],
  );
  const rail = useBackgroundRail();
  const go = useMemo(
    () => createOperations(rail, { live: false, seed: 0 }),
    [rail],
  );
  const runs = useMemo(() => prepareDay(g), [g]);
  const at = useRef(decisions[g.actions.length - 1]?.time ?? startDay);
  const [time, setTime] = useState(at.current);
  const [speed, setSpeed] = useState(360);
  const [paused, pause] = useState(false);
  const choice = decisions[g.actions.length];
  const route = g.lines[runs.target[g.actions.length]];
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
      go.advance(t);
      if (now - painted > (reduced ? 750 : 32) || t >= stopAt) {
        if (surface)
          showVehicles(
            surface.map,
            runs.day.flatMap((r) => r.engine.vehicles(t)),
            go.vehicles(t),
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
  }, [go, g, runs, stopAt, speed, paused, update, surface]);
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
      <section className="desk">
        <div className="scroll">
          <div className="eyebrow">Year {g.year} / Operations</div>
          <h1>{formatSimTime(time)}</h1>
          <progress
            value={time - startDay}
            max={endDay - startDay}
            aria-label="Day progress"
          />
          <div className="fieldrow">
            <button
              className="plain"
              disabled={!!waiting}
              onClick={() => pause(!paused)}
            >
              {paused ? "Resume" : "Pause"}
            </button>
            <button
              className="plain"
              onClick={() =>
                setSpeed(speed === 360 ? 900 : speed === 900 ? 60 : 360)
              }
            >
              {speed}× speed
            </button>
            <button className="plain" onClick={sound.toggle}>
              Sound {sound.enabled ? "on" : "off"}
            </button>
          </div>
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
                items={[choice.issue === "Snow" ? "response" : "spare"]}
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
          <h2>Modelled passengers</h2>
          {runs.day.map(({ line, engine }, i) => {
            const r = engine.results();
            return (
              <div className="opportunity" key={line.id}>
                <b>
                  {i + 1} · {line.name}
                </b>
                <p>
                  {r.carried} boarded · {r.waiting} waiting · {r.riding} aboard
                </p>
                <p>
                  {Math.round(r.peak * 100)}% peak load ·{" "}
                  {Math.round(r.onTimePct)}% on time
                </p>
              </div>
            );
          })}
          <p>
            Grey trains show the GO timetable. Only your additions count toward
            the budget.
          </p>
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
          <p>Skipping accepts any remaining delays at no extra cost.</p>
        </footer>
      </section>
    </>
  );
}
