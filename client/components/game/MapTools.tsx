import { useEffect, useState } from "react";
import { BusFront, Layers, TrainFront, TramFront } from "lucide-react";
import { useStreetMap } from "./CareerMap";
import type { Metric } from "@/lib/game/need";

const choices: Metric[] = ["Off", "Need", "Homes", "Service"];
export default function MapTools({
  metric,
  setMetric,
  existing,
  ttc,
}: {
  metric: Metric;
  setMetric: (m: Metric) => void;
  existing: boolean;
  ttc: boolean;
}) {
  const surface = useStreetMap();
  const [rail, setRail] = useState(true);
  const [bus, setBus] = useState(true);
  const [local, setLocal] = useState(true);
  useEffect(() => {
    if (!surface) return;
    const { map } = surface;
    map.setLayoutProperty("career-bus", "visibility", bus ? "visible" : "none");
    map.setLayoutProperty(
      "career-rail",
      "visibility",
      rail ? "visible" : "none",
    );
    map.setLayoutProperty(
      "career-ttc",
      "visibility",
      local ? "visible" : "none",
    );
    return () => {
      if (map.getCanvas()?.isConnected && map.getLayer("career-bus")) {
        map.setLayoutProperty("career-bus", "visibility", "visible");
        map.setLayoutProperty("career-rail", "visibility", "visible");
        map.setLayoutProperty("career-ttc", "visibility", "visible");
      }
    };
  }, [surface, bus, rail, local]);
  return (
    <div className="map-tools" role="group" aria-label="Map layers">
      <div className="tool-strip">
        <span aria-hidden>
          <Layers size={15} />
        </span>
        {choices.map((m) => (
          <button
            key={m}
            aria-label={m === "Need" ? "Transit need" : m}
            aria-pressed={metric === m}
            onClick={() => setMetric(m === metric ? "Off" : m)}
          >
            {m}
          </button>
        ))}
      </div>
      {(existing || ttc) && (
        <div className="tool-strip">
          {existing && (
            <>
              <button onClick={() => setBus(!bus)} aria-pressed={bus}>
                <BusFront size={14} /> GO bus
              </button>
              <button onClick={() => setRail(!rail)} aria-pressed={rail}>
                <TrainFront size={14} /> GO rail
              </button>
            </>
          )}
          {ttc && (
            <button onClick={() => setLocal(!local)} aria-pressed={local}>
              <TramFront size={14} /> TTC
            </button>
          )}
        </div>
      )}
      {metric !== "Off" && (
        <div className="map-caption">
          <i className={"level " + metric} />
          {metric === "Need"
            ? "Larger circles · higher estimated need"
            : metric === "Homes"
              ? "Population within 2 km"
              : "Weekday visits within 500 m"}
        </div>
      )}
    </div>
  );
}
