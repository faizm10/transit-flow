import { EmptyState as AstryxEmptyState } from "@astryxdesign/core/EmptyState";
import type { ComponentType, ReactNode } from "react";
import { cn } from "@/lib/utils";

export function EmptyState({ icon: Icon, title, description, action, variant, className }: {
  icon?: ComponentType<{ className?: string }>;
  title: string;
  description?: string;
  action?: ReactNode;
  variant?: "default" | "error";
  className?: string;
}) {
  const isError = variant === "error";
  return (
    <AstryxEmptyState
      title={title}
      description={description}
      icon={Icon && <Icon className={isError ? "size-5 text-danger" : "size-5 text-muted-foreground"} />}
      actions={action}
      className={cn("rounded-lg border border-dashed py-12", isError ? "border-danger/30 bg-danger-subtle" : "border-border bg-surface-sunken", className)}
    />
  );
}
