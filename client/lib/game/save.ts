import { z } from "zod";
import { historyLimit, maxRunMinutes, type Career } from "./career";
import { isGoLine, maxGoStops, goService } from "./goLines";
import { maxStops, validStop, serviceKey, rail } from "./lines";
import { construction, minHeadway, maxHeadway } from "./economy";
import { anniversary } from "./calendar";

export const saveKey = "transitflow.career";
const n = z.number().nonnegative();
const count = n.int();
const names = z.array(z.string());
const service = z.object({
  id: z.string().min(1),
  go: z.string().optional(),
  name: z.string(),
  minutes: z.number().positive().max(maxRunMinutes),
  headway: count.min(minHeadway).max(maxHeadway),
  vehicle: z.enum(["coach", "double", "rail"]),
  demand: n.max(100000),
  comparison: n.nullable(),
  transfers: count,
  diversion: n.max(1),
  tollKm: n,
  terminal: z.boolean(),
  priority: z.boolean(),
  legSeconds: z
    .array(n.positive())
    .max(maxGoStops - 1)
    .optional(),
  path: z
    .array(
      z.tuple([z.number().min(-180).max(180), z.number().min(-90).max(90)]),
    )
    .min(2)
    .optional(),
  stops: z
    .array(
      z.object({
        name: z.string(),
        code: z.string(),
        lat: z.number().min(-85.052).max(85.052),
        lon: z.number().min(-180).max(180),
      }),
    )
    .min(2)
    .max(maxGoStops),
});
const report = z.object({
  day: count.positive(),
  // Cutting a GO line can cost more fares than the plan earns.
  revenue: z.number(),
  expenses: n,
  capitalSpent: n,
  rental: n,
  balance: z.number(),
  net: z.number().int(),
  gross: z.number().int(),
  wait: n,
  reliability: n,
  peak: n,
  denied: count,
  approval: count,
  response: n,
  highlight: z.string(),
  problem: z.string(),
});
const common = z.object({
  network: z.enum(["go", "empty"]).default("go"),
  ttc: z.boolean().default(false),
  difficulty: z.enum(["Realistic", "Relaxed"]),

  seed: count,
  phase: z.enum(["plan", "run", "results", "over", "ending"]),
  capital: z.number(),
  approval: n.max(100),

  lines: z.array(service),
  assets: z.object({
    coach: count,
    double: count,
    rail: count,
    terminals: names,
    priority: names,
    stations: names.default([]),
    track: names.default([]),
  }),

  trust: n.max(1),
  lastHeadways: z.record(z.string(), n),
  fare: n,
  actions: z.array(z.boolean()).max(2),
  tutorial: z.boolean(),
});

const save = common.extend({
  version: z.literal(2),
  day: count.positive().max(90000000),
  railDays: count,
  lifetimeRides: count,
  history: z.array(report).max(historyLimit),
  period: z
    .object({
      days: count.positive(),
      profit: z.number(),
      purchases: n,
      rides: z.number().int(),
    })
    .optional(),
});
const legacy = common.extend({
  version: z.literal(1),
  year: count.positive().max(100000),
  operating: n,
  capital: n,
  opening: count.nullable(),
  history: z.array(z.object({ year: count, net: count, balance: z.number() })),
});

function migrate(raw: unknown) {
  const old = legacy.parse(raw);
  const settled = old.phase !== "plan" && old.phase !== "run";
  const years = old.year - (settled ? 0 : 1);
  if (
    old.history.length !== years ||
    old.history.some((r, i) => r.year !== i + 1)
  )
    return null;
  if (
    old.lines.some(
      (s) => s.vehicle === "rail" && (!old.opening || s.id !== rail.id),
    )
  )
    return null;
  // Keep prepaid stock and convert any pending project to a usable line.
  const lines =
    old.opening && !old.lines.some((s) => s.id === rail.id)
      ? [...old.lines, rail]
      : old.lines;
  return save.parse({
    ...old,
    version: 2,
    phase: "plan",
    day: anniversary(years),
    lines,
    actions: [],
    capital:
      old.capital +
      (settled ? Math.max(0, old.history.at(-1)!.balance) : old.operating),
    lifetimeRides: old.history.reduce((n, r) => n + r.net, 0),
    railDays: old.opening
      ? Math.max(0, anniversary(years) - anniversary(old.opening - 1))
      : 0,
    history: [],
  });
}
export function readCareer(raw: string | null): Career | null {
  if (!raw) return null;
  try {
    const input = JSON.parse(raw);
    const g = input.version === 1 ? migrate(input) : save.parse(input);
    if (!g || (g.phase !== "plan" && !g.lines.length)) return null;
    const completed = g.phase !== "plan" && g.phase !== "run";
    if (completed && !g.history.length) return null;
    const last = g.day - (completed ? 0 : 1);
    if (
      g.history.length > last ||
      g.history.some((r, i) => r.day !== last - g.history.length + 1 + i)
    )
      return null;
    if ((g.phase === "over") !== g.capital < 0) return null;
    if (g.phase === "ending" && g.day !== anniversary(10) - 1) return null;
    for (const line of g.lines) {
      if (line.go) {
        if (
          g.network !== "go" ||
          !isGoLine(line.go) ||
          line.id !== "go-" + line.go ||
          (line.vehicle === "rail") !== (goService(line.go).vehicle === "rail")
        )
          return null;
      } else if (line.stops.length > maxStops) return null;
      if (line.legSeconds && line.legSeconds.length !== line.stops.length - 1)
        return null;
      if (new Set(line.stops.map((s) => s.code)).size !== line.stops.length)
        return null;
      if (line.id === rail.id) {
        if (
          line.vehicle !== "rail" ||
          line.stops.length !== rail.stops.length ||
          line.stops.some((s, i) => s.code !== rail.stops[i].code)
        )
          return null;
      } else if (!line.stops.every(validStop)) return null;
    }
    if (new Set(g.lines.map((s) => s.id)).size !== g.lines.length) return null;
    if (new Set(g.lines.map(serviceKey)).size !== g.lines.length) return null;
    // Stations and track were free in earlier saves. Don't bill a train that
    // already runs. One still being planned pays like any other.
    if (!input.assets.track) {
      const running = g.lines.filter(
        (line) =>
          line.id === rail.id ||
          g.phase !== "plan" ||
          Object.hasOwn(g.lastHeadways, line.id),
      );
      const { stations, track } = construction(running, g.assets);
      g.assets = { ...g.assets, stations, track };
    }
    // Upgrades and tolls can no longer be edited. Keep what was paid for and
    // clear the rest so an old plan can't be stuck with an unwanted cost.
    if (g.phase === "plan")
      g.lines = g.lines.map((line) => ({
        ...line,
        tollKm: 0,
        terminal: g.assets.terminals.includes(line.id),
        priority: g.assets.priority.includes(line.id),
      }));
    return g;
  } catch {
    return null;
  }
}
