import { Badge } from "@astryxdesign/core/Badge";
import { StatusDot as AstryxStatusDot } from "@astryxdesign/core/StatusDot";
import type { ReactNode } from "react";

export type StatusTone = "neutral" | "info" | "success" | "warning" | "danger";

const tones = {
  neutral: "neutral",
  info: "accent",
  success: "success",
  warning: "warning",
  danger: "error",
} as const;

function StatusDot({ tone = "neutral", pulse }: { tone?: StatusTone; pulse?: boolean }) {
  return <AstryxStatusDot variant={tones[tone]} label={tone} isPulsing={pulse} aria-hidden />;
}

function Status({ tone = "neutral", pulse, children, className }: {
  tone?: StatusTone;
  pulse?: boolean;
  children: ReactNode;
  className?: string;
}) {
  return (
    <Badge
      variant={tone === "info" ? "info" : tones[tone]}
      label={children}
      icon={<StatusDot tone={tone} pulse={pulse} />}
      className={className}
    />
  );
}

export { Status, StatusDot };
