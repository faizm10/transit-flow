"use client";

import { createContext, useContext, useId, type ComponentProps, type ReactNode } from "react";
import { Tab, TabList } from "@astryxdesign/core/TabList";

const TabsContext = createContext({ id: "", value: "", onValueChange: (_value: string) => {} });

export function Tabs({ value, onValueChange, children, ...props }: ComponentProps<"div"> & {
  value: string;
  onValueChange: (value: string) => void;
}) {
  const id = useId();
  return (
    <TabsContext.Provider value={{ id, value, onValueChange }}>
      <div {...props}>{children}</div>
    </TabsContext.Provider>
  );
}

export function TabsList(props: Pick<ComponentProps<typeof TabList>, "children" | "className" | "aria-label">) {
  const { value, onValueChange } = useContext(TabsContext);
  return <TabList {...props} role="tablist" size="sm" value={value} onChange={onValueChange} hasDivider={false} layout="fill" overflow="visible" />;
}

export function TabsTrigger({ value, label, icon, className }: {
  value: string; label: string; icon?: ReactNode; className?: string;
}) {
  const { id } = useContext(TabsContext);
  return <Tab data-slot="tabs-trigger" id={`${id}-tab-${value}`} panelId={`${id}-panel-${value}`} value={value} label={label} icon={icon} className={className} />;
}

export function TabsContent({ value, ...props }: ComponentProps<"div"> & { value: string }) {
  const tabs = useContext(TabsContext);
  if (tabs.value !== value) return null;
  return <div {...props} role="tabpanel" id={`${tabs.id}-panel-${value}`} aria-labelledby={`${tabs.id}-tab-${value}`} />;
}
