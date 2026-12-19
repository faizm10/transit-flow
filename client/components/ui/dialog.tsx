"use client";

import { createContext, useContext, useId, type ComponentProps, type ReactNode } from "react";
import { Dialog as AstryxDialog } from "@astryxdesign/core/Dialog";
import { IconButton } from "@astryxdesign/core/IconButton";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";

const DialogState = createContext({ titleId: "", open: false, onOpenChange: (_open: boolean) => {} });

export function Dialog({ children, open, onOpenChange }: {
  children: ReactNode; open: boolean; onOpenChange: (open: boolean) => void;
}) {
  const titleId = useId();
  return <DialogState.Provider value={{ titleId, open, onOpenChange }}>{children}</DialogState.Provider>;
}

export function DialogContent({ className, children, showCloseButton = true }: {
  className?: string; children: ReactNode; showCloseButton?: boolean;
}) {
  const { titleId, open, onOpenChange } = useContext(DialogState);
  return (
    <AstryxDialog
      isOpen={open}
      onOpenChange={onOpenChange}
      aria-labelledby={titleId}
      padding={0}
      width="calc(100vw - 2rem)"
      maxHeight="calc(100dvh - 2rem)"
      className={cn("relative max-w-sm", className)}
    >
      {children}
      {showCloseButton && (
        <IconButton
          icon={<X />}
          label="Close"
          size="sm"
          className="absolute right-2 top-2"
          onClick={() => onOpenChange(false)}
        />
      )}
    </AstryxDialog>
  );
}

export function DialogHeader({ className, ...props }: ComponentProps<"div">) {
  return <div className={cn("flex flex-col gap-2", className)} {...props} />;
}

export function DialogTitle({ className, ...props }: ComponentProps<"h2">) {
  const { titleId } = useContext(DialogState);
  return <h2 {...props} className={cn("text-base font-medium", className)} id={titleId} tabIndex={-1} data-autofocus="dialog-title" />;
}

export function DialogDescription({ className, ...props }: ComponentProps<"p">) {
  return <p className={cn("text-sm text-muted-foreground", className)} {...props} />;
}
