import { Badge as AstryxBadge } from "@astryxdesign/core/Badge";
import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

export function Badge({ children, className, variant = "default", ...props }:
  ComponentProps<"span"> & { variant?: "default" | "outline" | "secondary" | "destructive" }) {
  return (
    <AstryxBadge
      {...props}
      label={children}
      variant={variant === "destructive" ? "error" : variant === "default" ? "green" : "neutral"}
      className={cn(variant === "outline" && "border border-border bg-transparent", className)}
    />
  );
}
