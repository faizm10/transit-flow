// Run the same rules, schedule and passenger simulation used by /play.
import {
  begin,
  buildRail,
  finish,
  grade,
  newCareer,
  nextYear,
  quote,
  score,
  totalRiders,
  town,
  type Career,
  type Difficulty,
} from "../lib/game/career";
import { opportunities } from "../lib/game/lines";
import { randomStream } from "../lib/operations";
import type { Service } from "../lib/game/economy";

const strategies = [
  "careful",
  "overspending",
  "one route",
  "balanced",
] as const;
type Strategy = (typeof strategies)[number];
const byDemand = [...opportunities].sort((a, b) => b.demand - a.demand);
function plan(game: Career, strategy: Strategy) {
  if (strategy === "one route") return { ...game, lines: [byDemand[0]] };
  if (strategy === "overspending") {
    // Buy as much high-frequency service as the fleet budget allows.
    // Restore service after cuts even if the operating budget is in deficit.
    const g: Career = { ...game, lines: [] };
    for (const line of [...byDemand].reverse()) {
      for (const headway of [15, 30, 60]) {
        const lines = [...g.lines, { ...line, headway }];
        if (quote({ ...g, lines }).capital.total > g.capital) continue;
        g.lines = lines;
        break;
      }
    }
    return g;
  }
  const careful = strategy === "careful";
  const reserve = game.operating * (careful ? 0.25 : 0.05);
  let g = game;
  function tryPlan(lines: Service[]) {
    const candidate = { ...g, lines };
    const q = quote(candidate);
    if (q.capital.total > g.capital || q.balance < reserve) return false;
    g = candidate;
    return true;
  }

  // A cautious office saves for rail and opens one bus line per year.
  // The balanced office follows requests and improves service earlier.
  const choices = careful ? byDemand : [town(g), ...byDemand];
  for (const s of choices) {
    if (g.lines.some((l) => l.id === s.id)) continue;
    if (tryPlan([...g.lines, s]) && careful) break;
  }
  if (g.year <= 7) g = buildRail(g);
  for (const s of g.lines) {
    if (s.vehicle === "rail") continue;
    if (!careful && !s.priority && g.year >= 3)
      tryPlan(
        g.lines.map((l) => (l.id === s.id ? { ...l, priority: true } : l)),
      );
    if (
      s.headway === 60 &&
      (!careful || g.lines.length >= opportunities.length)
    )
      tryPlan(g.lines.map((l) => (l.id === s.id ? { ...l, headway: 30 } : l)));
  }
  return g;
}
function play(difficulty: Difficulty, seed: number, strategy: Strategy) {
  let game = newCareer(difficulty, seed);
  while (game.phase === "plan") {
    const running = begin(plan(game, strategy));
    if (running.phase !== "run")
      throw new Error("Invalid plan for " + strategy);
    const respond = strategy !== "one route";
    game = finish({ ...running, actions: [respond, respond] });
    if (process.env.TRACE && count === 1) {
      const r = game.history.at(-1)!;
      console.log(
        strategy,
        game.year,
        game.lines.length,
        game.approval,
        r.net,
        r.balance,
        game.capital,
        game.opening,
      );
    }
    game = nextYear(game);
  }
  return game;
}
const count = Number(process.argv[2] ?? 64);
if (!Number.isSafeInteger(count) || count < 1)
  throw new Error("Supply a positive number of seeds");
for (const difficulty of ["Realistic", "Relaxed"] as const) {
  const random = randomStream(2026);
  const results = strategies.map((strategy) => ({
    strategy,
    survived: 0,
    first: 0,
    gradeA: 0,
    railOpen: 0,
    rides: 0,
  }));
  for (let i = 0; i < count; i++) {
    const seed = Math.floor(random() * 4294967296);
    const games = strategies.map((strategy) =>
      play(difficulty, seed, strategy),
    );
    const scores = games.map((g) =>
      g.phase === "ending" ? score(g) : -Infinity,
    );
    const high = Math.max(...scores);
    for (let j = 0; j < games.length; j++) {
      const g = games[j],
        row = results[j];
      if (g.phase !== "ending") continue;
      row.survived++;
      if (scores[j] === high) row.first++;
      if (grade(g) === "A") row.gradeA++;
      if (g.opening && g.opening <= 10) row.railOpen++;
      row.rides += totalRiders(g);
    }
  }
  console.log(
    difficulty,
    count,
    "seeds. Ties share first place. Rides averaged over survivors.",
  );
  console.table(
    results.map((r) => ({
      ...r,
      rides: r.survived ? Math.round(r.rides / r.survived) : null,
    })),
  );
}
