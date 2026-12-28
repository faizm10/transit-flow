import type { GameProps } from "./Plan";

export function Tutorial({ game, update }: GameProps) {
  if (!game.tutorial || game.day !== 1) return null;
  let step = 1;
  let tip =
    "Choose Bus or Train to add a line or change one of GO’s. Larger coral circles show areas with more unmet demand.";
  if (game.phase === "results") {
    step = 3;
    tip =
      "Your closing cash carries into tomorrow. Keep serving busy stops to earn fares and grow your network.";
  } else if (game.phase === "run") {
    step = 2;
    tip =
      "The clock stops for two decisions. Weigh the response cost against the delay. Skip day accepts any remaining delays.";
  } else if (game.lines.length) {
    tip =
      "Set minutes between departures. Check today’s profit and purchases below, then run one day.";
  }
  return (
    <aside className="tutorial" aria-label="First-day guide">
      <div className="fieldrow">
        <b>First day · {step} of 3</b>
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
