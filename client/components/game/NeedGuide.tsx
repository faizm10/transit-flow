import type { GapEndpoint } from "@/lib/networkGaps";
import { zoneText, type Zone } from "@/lib/game/need";

export function NeedGuide({
  zones,
  choose,
  ttc,
}: {
  zones: Zone[];
  choose: (s: GapEndpoint) => void;
  ttc: boolean;
}) {
  return (
    <details className="need-guide">
      <summary>Where is service needed?</summary>
      <p>
        More residents and fewer trains or buses mean higher need. Each stop you
        serve reduces the gap. Pick an area to add a stop.
      </p>
      {zones.slice(0, 5).map((zone) => (
        <button key={zone.stop.code} onClick={() => choose(zone.stop)}>
          <i className={"level " + zone.level} aria-hidden />
          <span>
            {zone.stop.name}
            <small>{zoneText(zone)}</small>
          </span>
          <span aria-hidden>+</span>
        </button>
      ))}
      <p>
        Game estimate using 2021 Census areas within 2 km of a GO bus stop.
        Counts scheduled GO{ttc && ", TTC"} and planned visits within 500 m.{" "}
        {ttc ? "Other local transit is" : "Local transit is"} excluded.
      </p>
    </details>
  );
}
