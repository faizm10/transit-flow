import { useState } from "react";
import { validFrequency, minHeadway, maxHeadway } from "@/lib/game/economy";

export function Frequency({
  value,
  change,
}: {
  value: number;
  change: (n: number) => void;
}) {
  const [text, setText] = useState<string | null>(null);
  const valid = text === null || validFrequency(Number(text));
  return (
    <div className="interval">
      <label className="fieldrow">
        Frequency
        <span>
          Every{" "}
          <input
            type="number"
            inputMode="numeric"
            aria-label="Minutes between departures"
            min={minHeadway}
            max={maxHeadway}
            step={1}
            value={text ?? value}
            aria-invalid={!valid}
            onChange={(e) => {
              setText(e.target.value);
              if (validFrequency(e.target.valueAsNumber))
                change(e.target.valueAsNumber);
            }}
            onBlur={() => setText(null)}
            onKeyDown={(e) => {
              if (e.key === "Enter") e.currentTarget.blur();
            }}
          />{" "}
          min
        </span>
      </label>
      {!valid && (
        <p className="warning" role="alert">
          Enter {minHeadway}–{maxHeadway} whole minutes. The last valid interval
          is {value} min.
        </p>
      )}
    </div>
  );
}
