import * as React from "react"
import { Card } from "@astryxdesign/core/Card"

import { cn } from "@/lib/utils"

function Panel({
  className,
  variant = "default",
  ...props
}: React.ComponentProps<"div"> & { variant?: "default" | "sunken" | "plain" }) {
  const cardVariant = { default: "default", sunken: "muted", plain: "transparent" } as const;
  return <Card padding={0} variant={cardVariant[variant]} className={className} {...props} />;
}

function PanelHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="panel-header"
      className={cn(
        "flex items-start justify-between gap-4 px-5 pt-4 pb-3",
        className
      )}
      {...props}
    />
  )
}

function PanelTitle({ className, ...props }: React.ComponentProps<"h2">) {
  return (
    <h2
      data-slot="panel-title"
      className={cn("text-sm font-medium text-foreground", className)}
      {...props}
    />
  )
}

function PanelDescription({ className, ...props }: React.ComponentProps<"p">) {
  return (
    <p
      data-slot="panel-description"
      className={cn("mt-1 text-sm text-muted-foreground", className)}
      {...props}
    />
  )
}

function PanelContent({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="panel-content"
      className={cn("px-5 pb-5", className)}
      {...props}
    />
  )
}

/** Footer rule + muted well, for actions attached to a panel. */
function PanelFooter({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="panel-footer"
      className={cn(
        "flex items-center justify-end gap-2 rounded-b-xl border-t border-border bg-surface-sunken px-5 py-3",
        className
      )}
      {...props}
    />
  )
}

export {
  Panel,
  PanelContent,
  PanelDescription,
  PanelFooter,
  PanelHeader,
  PanelTitle,
}
