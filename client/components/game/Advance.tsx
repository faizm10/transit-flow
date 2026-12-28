import { FastForward, Play } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { begin, simulateDays, type Career } from "@/lib/game/career";
import { dateLabel } from "@/lib/game/calendar";
import { currency } from "./Money";
import type { GameProps } from "./Plan";

export function Advance({
  game,
  update,
  disabled,
}: GameProps & { disabled: boolean }) {
  const modal = useRef<HTMLDialogElement>(null);
  const [days, setDays] = useState(0);
  const [latest, setLatest] = useState<Career | null>(null);
  useEffect(() => {
    if (!days) return;
    const simulation = simulateDays(game, days);
    let frame: number;
    let result: Career | undefined;
    function batch() {
      // Yield often enough to show progress and let a player stop a long run.
      const until = performance.now() + 12;
      let remaining = 5;
      do {
        const step = simulation.next();
        if (step.done) {
          modal.current?.close();
          if (result) update(result);
          return;
        }
        result = step.value;
      } while (--remaining > 0 && performance.now() < until);
      setLatest(result);
      frame = requestAnimationFrame(batch);
    }
    frame = requestAnimationFrame(batch);
    return () => cancelAnimationFrame(frame);
  }, [days, game, update]);
  return (
    <>
      <div className="run-actions">
        <button
          className="primary"
          disabled={disabled}
          onClick={() => update(begin(game))}
        >
          <Play size={15} fill="currentColor" /> Run day
        </button>
        <button
          className="secondary"
          disabled={disabled}
          onClick={() => modal.current?.showModal()}
        >
          <FastForward size={15} />
          Fast-forward
        </button>
      </div>
      <dialog
        ref={modal}
        aria-label="Fast-forward"
        onCancel={(e) => {
          if (days) e.preventDefault();
        }}
      >
        <h2>Fast-forward</h2>
        {days ? (
          <>
            <p role="status">
              {latest?.period?.days ?? 0} of {days} days ·{" "}
              {dateLabel(latest?.day ?? game.day)}
            </p>
            <progress
              aria-label="Days simulated"
              value={latest?.period?.days ?? 0}
              max={days}
            />
            <p>Cash {currency(latest?.capital ?? game.capital)}</p>
            <button
              className="secondary wide"
              disabled={!latest}
              onClick={() => {
                if (latest) {
                  modal.current?.close();
                  update(latest);
                }
              }}
            >
              Stop here
            </button>
          </>
        ) : (
          <>
            <p>
              Keep your current lines, fares and frequencies. Each day runs
              separately and accepts delays without paying for a response. If
              cash falls below zero, the game ends.
            </p>
            {[7, 30, 365].map((n) => (
              <button
                className="secondary wide"
                key={n}
                onClick={() => setDays(n)}
              >
                Simulate {n} days
              </button>
            ))}
            <button className="plain" onClick={() => modal.current?.close()}>
              Cancel
            </button>
          </>
        )}
      </dialog>
    </>
  );
}
