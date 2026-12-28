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
    update(newCareer(difficulty, Math.floor(Math.random() * 1e8), network));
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
              <small>Year</small>
              <strong>
                {g.year} · {2025 + g.year}
              </strong>
            </div>
            <div>
              <small>Annual funds</small>
              <Money
                amount={g.operating}
                caption="Operating grant"
                detail="Annual funding before fares. Pays for service and response crews."
              />
            </div>
            <div>
              <small>Capital</small>
              <Money
                amount={g.capital}
                caption="Capital available"
                detail="Carryover plus annual allocation for vehicles and construction."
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
        <CareerMap network={g?.network ?? network}>
          {!g ? (
            <>
              <Network lines={[]} />
              <section className="welcome">
                <div className="eyebrow">
                  Greater Toronto & Hamilton · 01—10
                </div>
                <h1>Career mode</h1>
                <p>
                  Build bus lines, carry more riders and grow your network over
                  ten years.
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
                <fieldset>
                  <legend>Funding</legend>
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
                      ? "50% more money for vehicles and service."
                      : "Standard funding and real-world cost estimates."}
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
                  {save ? " · Year " + save.year + " · " + save.phase : ""}
                </button>
                <details
                  open={help}
                  onToggle={(e) => setHelp(e.currentTarget.open)}
                >
                  <summary>How to play</summary>
                  <p>
                    Create your own bus line or pick a suggestion. Once a year
                    you can ask council to help fund a new line you designed.
                    Check both budgets. Vehicles and upgrades stay with you. Tap
                    any amount for its source. Respond to weekday incidents or
                    skip to results. Three consecutive operating deficits close
                    the office. Earn a grade after year ten, then keep playing.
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
