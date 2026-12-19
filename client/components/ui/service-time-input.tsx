"use client";

import { useState } from "react";
import { TextInput } from "@astryxdesign/core/TextInput";

// GTFS times can run past midnight within the same service day (e.g. 25:10).
export function isServiceTime(value: string) {
  return /^\d{2}:[0-5]\d$/.test(value.trim());
}

export function ServiceTimeInput({ label, value, onChange }: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  const [draft, setDraft] = useState({ source: value, text: value });
  const text = draft.source === value ? draft.text : value;

  return (
    <TextInput
      label={label}
      isLabelHidden
      placeholder="HH:MM"
      value={text}
      onChange={(next) => {
        const time = next.trim();
        const isComplete = isServiceTime(time);
        setDraft({ source: isComplete ? time : value, text: next });
        if (isComplete && time !== value) onChange(time);
      }}
      onBlur={() => setDraft({ source: value, text: value })}
      size="sm"
      width="100%"
    />
  );
}
