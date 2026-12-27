import type { GameProps } from "./Plan";

export function Tutorial({ game, update }: GameProps) {
  if (!game.tutorial || game.year !== 1) return null;
  let step = 1;
  let tip =
    "Choose Create line to connect your own stops and ask council for funding. Or start with a suggested route.";
  if (game.phase === "results") {
    step = 3;
    tip =
      "Compare waits with your operating balance. Only unused capital carries over. More new rides and higher approval increase next year’s grants.";
  } else if (game.phase === "run") {
    step = 2;
    tip =
      "The clock stops for two decisions. Weigh the response cost against the delay. Skip day accepts any remaining delays.";
  } else if (game.lines.length) {
    tip =
      "Try a different frequency. Capital buys the fleet once. Check that fares and the operating grant cover service, then run the weekday.";
  }
  return (
    <aside className="tutorial" aria-label="First-year guide">
      <div className="fieldrow">
        <b>First year · {step} of 3</b>
        <button
          className="plain"
          onClick={() => update({ ...game, tutorial: false })}
        >
          Skip tutorial
        </button>
      </div>
      <p>{tip}</p>
    </aside>
  );
}
