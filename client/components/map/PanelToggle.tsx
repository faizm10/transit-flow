"use client";

import { ChevronLeft } from "lucide-react";
import { useShell } from "./shellContext";

/**
 * Sits on the edge between the panel and the map. Hiding the panel keeps it
 * mounted, so drafts survive. With no panel open, `onOpen` supplies one.
 */
export default function PanelToggle({ onOpen }: { onOpen?: () => void }) {
  const { collapsed, setCollapsed } = useShell();
  const hidden = collapsed || !!onOpen;
  const label = hidden ? "Show panel" : "Hide panel";
  return (
    <button
      type="button"
      className="panel-toggle"
      aria-label={label}
      aria-expanded={!hidden}
      title={label}
      onClick={() => {
        setCollapsed(!hidden);
        onOpen?.();
      }}
    >
      <ChevronLeft size={18} aria-hidden />
    </button>
  );
}
