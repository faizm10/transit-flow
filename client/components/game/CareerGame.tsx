"use client";
import Link from "next/link";
import { useEffect, useState, useCallback, useRef } from "react";
import { TrainFront, ArrowRight } from "lucide-react";
import { AnimatedThemeToggler } from "@/components/ui/animated-theme-toggler";
import {
  newCareer,
  totalRiders,
  type Career,
  type StartingNetwork,
  type Difficulty,
} from "@/lib/game/career";
import { dateLabel } from "@/lib/game/calendar";
import { readCareer, saveKey } from "@/lib/game/save";
import { Plan } from "./Plan";
import { RunDay } from "./RunDay";
import Network from "./Network";
import { CareerMap } from "./CareerMap";
import { Money } from "./Money";
import { Results } from "./Results";

export default function CareerGame() {
  const [save, setSave] = useState<Career | null>(null);
  const [ready, setReady] = useState(false);
  const [menu, setMenu] = useState(true);
  const [help, setHelp] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [difficulty, setDifficulty] = useState<Difficulty>("Realistic");
  const [network, setNetwork] = useState<StartingNetwork>("go");
  const [ttc, setTtc] = useState(false);
  const [notice, setNotice] = useState("");
  useEffect(() => {
    try {
      const raw = localStorage.getItem(saveKey);
      const loaded = readCareer(raw);
      setSave(loaded);
      if (raw && !loaded)
        setNotice(
          "This save is damaged or from another version. Start a new career to replace it.",
        );
    } catch {
      setNotice("Browser storage is unavailable. You can play without saving.");
    }
    setReady(true);
  }, []);
  const update = useCallback((game: Career) => {
    setSave(game);
    try {
      localStorage.setItem(saveKey, JSON.stringify(game));
      setNotice("");
    } catch {
      setNotice("Unable to save in this browser. Keep this tab open.");
    }
  }, []);
  function start() {
    if (save && !confirm) {
      setConfirm(true);
      return;
    }
    update(
      newCareer(difficulty, Math.floor(Math.random() * 1e8), network, ttc),
    );
    setMenu(false);
    setConfirm(false);
  }
  const g = menu ? null : save;
  const board = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!g?.phase) return;
    const title = board.current?.querySelector("h1");
    if (title) {
      title.tabIndex = -1;
      title.focus({ preventScroll: true });
      title.parentElement?.scrollTo(0, 0);
    }
  }, [g?.phase]);
  return (
    <main className="game marketing-shell">
      <header className="mast">
        <Link className="brand" href="/">
          <TrainFront size={21} />
          TransitFlow
        </Link>
        {g && (
          <div className="metrics">
            <div>
              <small>Day {g.day}</small>
              <strong>{dateLabel(g.day)}</strong>
            </div>
            <div>
              <small>Cash</small>
              <Money
                amount={g.capital}
                caption="Available cash"
                full
                detail="Starting cash plus daily profits, less losses and purchases. Select Budget to see your forecast."
              />
            </div>
            <div>
              <small>New rides</small>
              <strong>{totalRiders(g).toLocaleString()}</strong>
            </div>
            <div className="approval">
              <small>Approval</small>
              <strong>
                <meter
                  aria-label="Public approval"
                  min={0}
                  max={100}
                  value={g.approval}
                />
                {g.approval}%
              </strong>
            </div>
          </div>
        )}
        <div className="tools">
          {g ? (
            <button onClick={() => setMenu(true)}>Menu</button>
          ) : (
            <Link href="/map">Sandbox ↗</Link>
          )}
          <AnimatedThemeToggler className="inline-flex items-center justify-center size-9 [&_svg]:size-4" />
        </div>
      </header>
      {notice && (
        <div className="warning" role="status">
          {notice}
        </div>
      )}
      <div ref={board} className={g ? "board" : "board intro"}>
        <CareerMap
          serviceDay={g?.day ?? 1}
          network={g?.network ?? network}
          ttc={g?.ttc ?? ttc}
        >
          {!g ? (
            <>
              <Network lines={[]} />
              <section className="welcome">
                <div className="eyebrow">Greater Toronto & Hamilton</div>
                <h1>Career mode</h1>
                <p>
                  Place stops and stations anywhere. Run buses and trains, then
                  reinvest your daily profits.
                </p>
                <fieldset>
                  <legend>Starting network</legend>
                  <div className="tabs">
                    <button
                      aria-pressed={network === "empty"}
                      onClick={() => setNetwork("empty")}
                    >
                      Start from scratch
                    </button>
                    <button
                      aria-pressed={network === "go"}
                      onClick={() => setNetwork("go")}
                    >
                      Expand GO
                    </button>
                  </div>
                  <p>
                    {network === "empty"
                      ? "Start with no GO buses or trains. You choose the first line."
                      : "Keep scheduled GO buses and trains. Pay only for lines you add."}
                  </p>
                </fieldset>
                <label className="option">
                  <input
                    type="checkbox"
                    checked={ttc}
                    onChange={(e) => setTtc(e.target.checked)}
                  />
                  <span>
                    <b>Include the TTC</b> · harder
                    <small>
                      Subways, streetcars and buses compete for riders in
                      Toronto.
                    </small>
                  </span>
                </label>
                <fieldset>
                  <legend>Starting cash</legend>
                  <div className="tabs">
                    {(["Realistic", "Relaxed"] as const).map((mode) => (
                      <button
                        key={mode}
                        aria-pressed={difficulty === mode}
                        onClick={() => setDifficulty(mode)}
                      >
                        {mode}
                      </button>
                    ))}
                  </div>
                  <p>
                    {difficulty === "Relaxed"
                      ? "$17,625,000 to start · 50% more cash."
                      : "$11,750,000 to start · Real-world cost estimates."}
                  </p>
                </fieldset>
                {confirm && (
                  <p className="warning" role="alert">
                    This will replace your saved career.
                  </p>
                )}
                <button
                  disabled={!ready}
                  className="primary wide"
                  onClick={start}
                >
                  {confirm ? "Replace saved career" : "New career"}
                  <ArrowRight size={17} />
                </button>
                <button
                  className="secondary wide"
                  disabled={!save}
                  onClick={() => {
                    setMenu(false);
                    setConfirm(false);
                  }}
                >
                  Continue
                  {save ? " · Day " + save.day + " · " + save.phase : ""}
                </button>
                <details
                  open={help}
                  onToggle={(e) => setHelp(e.currentTarget.open)}
                >
                  <summary>How to play</summary>
                  <p>
                    Choose Bus or Train and tap the map in order. Set minutes
                    between departures, then add the line. Buy buses once and
                    rent trains by the day. New stations and track are paid for
                    once. Check Budget to change fares. Run a day or skip to its
                    results. Keep cash above zero to expand. Get a grade after
                    ten years and keep playing.{" "}
                  </p>
                </details>
                <p className="fine">
                  Independent simulation. No affiliation with GO Transit or
                  Metrolinx. Autosaves on this device.
                </p>
              </section>
            </>
          ) : g.phase === "plan" ? (
            <Plan game={g} update={update} />
          ) : g.phase === "run" ? (
            <RunDay game={g} update={update} />
          ) : (
            <Results game={g} update={update} exit={() => setMenu(true)} />
          )}
        </CareerMap>
      </div>
    </main>
  );
}
