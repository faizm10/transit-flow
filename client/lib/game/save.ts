import { z } from "zod";
import type { Career } from "./career";
import { marketId, rail } from "./lines";

export const saveKey = "transitflow.career";
const n = z.number().nonnegative();
const count = n.int();
const names = z.array(z.string());
const service = z.object({
  id: z.string().min(1),
  name: z.string(),
  minutes: z.number().positive().max(600),
  headway: z.union([z.literal(15), z.literal(30), z.literal(60)]),
  vehicle: z.enum(["coach", "double", "rail"]),
  demand: n.max(100000),
  comparison: n.nullable(),
  transfers: count,
  diversion: n.max(1),
  tollKm: n,
  terminal: z.boolean(),
  priority: z.boolean(),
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
    .max(6),
});
const report = z.object({
  year: count,
  revenue: n,
  expenses: n,
  capitalSpent: n,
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
  difficulty: z.enum(["Realistic", "Relaxed"]),
  year: count.min(1),
  seed: count,
  phase: z.enum(["plan", "run", "results", "over", "ending"]),
  capital: n,
  operating: n,
  approval: n.max(100),
  strikes: count,
  lines: z.array(service).max(20),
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
    if (g.lines.some((s) => s.vehicle === "rail" && s.id !== rail.id))
      return null;
    if (new Set(g.lines.map((s) => marketId(s.stops))).size !== g.lines.length)
      return null;
    return g;
  } catch {
    return null;
  }
}
