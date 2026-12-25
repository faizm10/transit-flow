"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import type { StopsDiff, SummaryStop } from "@/lib/gtfsCompare/types";

const PAGE = 50;

/** Both sides of a street usually share a name; list it once. */
function countByName(stops: SummaryStop[]): { name: string; note: string }[] {
  const counts = new Map<string, number>();
  for (const s of stops) counts.set(s.name, (counts.get(s.name) ?? 0) + 1);
  return [...counts].map(([name, n]) => ({ name, note: n > 1 ? `${n} stops` : "" }));
}

function StopList({ title, items }: { title: string; items: { name: string; note: string }[] }) {
  const [all, setAll] = useState(false);
  if (items.length === 0) return null;
  return (
    <section>
      <h3 className="font-medium text-[var(--landing-ink)]">{title}</h3>
      <ul className="mt-2 space-y-1.5 text-sm">
        {(all ? items : items.slice(0, PAGE)).map((item, i) => (
          <li key={i} className="text-[var(--landing-fg)]">
            {item.name}
            {item.note && <span className="text-[var(--landing-muted)]"> · {item.note}</span>}
          </li>
        ))}
      </ul>
      {!all && items.length > PAGE && (
        <Button variant="ghost" size="sm" className="mt-2 pointer-coarse:min-h-11" onClick={() => setAll(true)}>
          {`Show all ${items.length}`}
        </Button>
      )}
    </section>
  );
}

export function StopChanges({ stops, query }: { stops: StopsDiff; query: string }) {
  const q = query.trim().toLowerCase();
  const matches = (item: { name: string; note: string }) => `${item.name} ${item.note}`.toLowerCase().includes(q);
  const lists = [
    { title: "Added", items: countByName(stops.added) },
    { title: "Removed", items: countByName(stops.removed) },
    { title: "Renamed", items: stops.renamed.map((r) => ({ name: r.stop.name, note: `was ${r.oldName}` })) },
    { title: "Moved", items: stops.moved.map((m) => ({ name: m.stop.name, note: `${m.meters.toLocaleString("en-CA")} m away` })) },
  ].map((list) => ({ ...list, items: list.items.filter(matches) }));

  if (lists.every((l) => l.items.length === 0)) {
    return (
      <p className="py-12 text-center text-[var(--landing-muted)]">
        {q ? `No changed stops match “${query.trim()}”.` : "No stops changed."}
      </p>
    );
  }
  return (
    <div className="grid gap-x-10 gap-y-8 pt-4 sm:grid-cols-2">
      {lists.map((l) => <StopList key={l.title} {...l} />)}
    </div>
  );
}
