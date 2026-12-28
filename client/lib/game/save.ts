import { z } from "zod";
import type { Career } from "./career";
import { maxStops, isBusStop, marketId, rail } from "./lines";
import { costs } from "./costs";

export const saveKey = "transitflow.career";
const n = z.number().nonnegative();
const count = n.int();
const names = z.array(z.string());
const service = z.object({
  id: z.string().min(1),
  name: z.string(),
  minutes: z.number().positive().max(24000),
  headway: z.union([z.literal(15), z.literal(30), z.literal(60)]),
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
    .max(maxStops - 1)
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
        lat: z.number().min(42).max(46),
        lon: z.number().min(-82).max(-77),
      }),
    )
    .min(2)
    .max(maxStops),
});
const report = z.object({
  year: count,
  revenue: n,
  expenses: n,
  capitalSpent: n,
  councilGrant: n.optional(),
  balance: z.number(),
  net: count,
  gross: count,
  wait: n,
  reliability: n,
  peak: n,
  denied: count,
  approval: count,
  response: n,
  highlight: z.string(),
  problem: z.string(),
  request: z.boolean(),
});
const save = z.object({
  version: z.literal(1),
  network: z.enum(["go", "empty"]).default("go"),
  difficulty: z.enum(["Realistic", "Relaxed"]),
  year: count.min(1),
  seed: count,
  phase: z.enum(["plan", "run", "results", "over", "ending"]),
  capital: n,
  operating: n,
  approval: n.max(100),
  strikes: count,
  lines: z.array(service),
  council: z
    .object({
      id: z.string(),
      name: z.string(),
      grant: n.max(costs.coach.value),
      reason: z.string(),
    })
    .optional(),
  assets: z.object({
    coach: count,
    double: count,
    rail: count,
    terminals: names,
    priority: names,
  }),
  history: z.array(report),
  opening: count.nullable(),
  trust: n.max(1),
  lastHeadways: z.record(z.string(), n),
  fare: n,
  actions: z.array(z.boolean()).max(2),
  tutorial: z.boolean(),
});
export function readCareer(raw: string | null): Career | null {
  if (!raw) return null;
  try {
    const g = save.parse(JSON.parse(raw));
    if (g.phase !== "plan" && !g.lines.length) return null;
    const completed =
      g.phase === "results" || g.phase === "over" || g.phase === "ending";
    if (g.history.length !== g.year - (completed ? 0 : 1)) return null;
    if (g.phase === "ending" && g.year !== 10) return null;
    if ((g.phase === "over") !== g.strikes >= 3) return null;
    if (g.history.some((r, i) => r.year !== i + 1)) return null;
    for (const line of g.lines) {
      if (line.legSeconds && line.legSeconds.length !== line.stops.length - 1)
        return null;
      if (new Set(line.stops.map((s) => s.code)).size !== line.stops.length)
        return null;
      if (line.vehicle === "rail") {
        if (line.id !== rail.id || !g.opening || g.opening > g.year)
          return null;
      } else if (!line.stops.every((s) => isBusStop(s.code))) return null;
    }
    if (new Set(g.lines.map((s) => s.id)).size !== g.lines.length) return null;
    if (new Set(g.lines.map((s) => marketId(s.stops))).size !== g.lines.length)
      return null;
    return g;
  } catch {
    return null;
  }
}
