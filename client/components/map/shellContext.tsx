"use client";

import { createContext, useContext, useEffect } from "react";

interface Shell {
  /** Record whether part of the Design tab holds unsaved work. */
  report: (source: string, unsaved: boolean) => void;
  /** Skip the next "discard changes?" question, for example after saving. */
  allowLeave: () => void;
  /** The side panel is hidden to show the whole map. */
  collapsed: boolean;
  setCollapsed: (collapsed: boolean) => void;
}

export const ShellContext = createContext<Shell>({
  report: () => {},
  allowLeave: () => {},
  collapsed: false,
  setCollapsed: () => {},
});
export const useShell = () => useContext(ShellContext);

/** Ask before the player leaves Design while `unsaved` is true. */
export function useUnsaved(source: string, unsaved: boolean) {
  const { report } = useShell();
  useEffect(() => {
    report(source, unsaved);
    return () => report(source, false);
  }, [report, source, unsaved]);
}
