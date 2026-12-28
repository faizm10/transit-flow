import { useState } from "react";
import { ChevronRight } from "lucide-react";
import { goLines, goService } from "@/lib/game/goLines";
import type { Service } from "@/lib/game/economy";

/** Pick one of GO's own lines to change. */
export function GoLineList({
  train,
  lines,
  open,
  preview,
}: {
  train: boolean;
  lines: Service[];
  open: (route: string) => void;
  preview: (service?: Service) => void;
}) {
  const [query, setQuery] = useState("");
  const words = query.toLowerCase().trim().split(/\s+/);
  const found = goLines.filter((line) => {
    if ((line.type === 2) !== train) return false;
    const { name, stops } = goService(line.route);
    const text = [line.route, name, ...stops.map((s) => s.name)]
      .join(" ")
      .toLowerCase();
    return words.every((w) => text.includes(w));
  });
  return (
    <div className="builder go-lines">
      <p>
        Change the stops or minutes between departures. GO still pays for its
        own service. You pay for what you add and earn the extra fares.
      </p>
      {!train && (
        <label className="search-stop">
          Search GO bus lines
          <input
            type="search"
            autoComplete="off"
            placeholder="Route number, town or stop"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
      )}
      {!found.length && <p role="status">No matching GO lines.</p>}
      <ul>
        {found.map(({ route }) => {
          const base = goService(route);
          const mine = lines.find((s) => s.go === route);
          return (
            <li key={route}>
              <button
                aria-label={"Edit " + base.name}
                onClick={() => open(route)}
                onMouseEnter={() => preview(mine ?? base)}
                onMouseLeave={() => preview()}
                onFocus={() => preview(mine ?? base)}
                onBlur={() => preview()}
              >
                <span>
                  {base.name}
                  <small>
                    {(mine ?? base).stops.length} stops · about every{" "}
                    {(mine ?? base).headway} min
                  </small>
                </span>
                {mine && <small>Edited</small>}
                <ChevronRight size={16} aria-hidden />
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
