import { ProgressBar } from "@astryxdesign/core/ProgressBar";

export function Progress({ value, max, className, "aria-label": label = "Progress" }: {
  value?: number | null;
  max?: number;
  className?: string;
  "aria-label"?: string;
}) {
  return (
    <ProgressBar
      value={value ?? undefined}
      max={max}
      className={className}
      label={label}
      isLabelHidden
      isIndeterminate={value == null}
    />
  );
}
