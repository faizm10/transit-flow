// Run the same rules, schedule and passenger simulation used by career mode.
import {
  begin,
  decisionsFor,
  finish,
  grade,
  newCareer,
  nextDay,
  quote,
  score,
  totalRiders,
  type Career,
  type Difficulty,
} from "../lib/game/career";
import { opportunities } from "../lib/game/lines";
import { randomStream } from "../lib/operations";

const strategies = [
  "careful",
  "overspending",
  "one route",
  "balanced",
] as const;
type Strategy = (typeof strategies)[number];
const byDemand = [...opportunities].sort((a, b) => b.demand - a.demand);

function plan(game: Career, strategy: Strategy) {
  if (game.day !== 1 && game.day % 90 !== 0) return game;
  if (strategy === "one route") return { ...game, lines: [byDemand[0]] };
  if (strategy === "overspending") {
    const lines = [];
    for (const line of [...byDemand].reverse()) {
      for (const headway of [15, 30, 60]) {
        const candidate = { ...line, headway };
        if (
          quote({ ...game, lines: [...lines, candidate] }).capital.total >
          game.capital
        )
          continue;
        lines.push(candidate);
        break;
      }
    }
    return { ...game, lines };
  }
  // Reinvest quarterly, holding a cash reserve and avoiding loss-making
  // additions. The cautious operator expands only after a profitable quarter.
  const careful = strategy === "careful";
  if (
    careful &&
    game.history.length &&
    game.history.reduce((n, r) => n + r.balance, 0) < 0
  )
    return game;
  let current = game;
  for (const line of byDemand) {
    if (current.lines.some((s) => s.id === line.id)) continue;
    const candidate = { ...current, lines: [...current.lines, line] };
    const q = quote(candidate);
    if (q.capital.total > current.capital - (careful ? 4000000 : 1500000))
      continue;
    if (
      current.lines.length &&
      q.balance - quote(current).balance < (careful ? 500 : 100)
    )
      continue;
    current = candidate;
    if (careful) break;
  }
  return current;
}
function play(difficulty: Difficulty, seed: number, strategy: Strategy) {
  let game = newCareer(difficulty, seed);
  while (game.phase === "plan") {
    const running = begin(plan(game, strategy));
    if (running.phase !== "run")
      throw new Error("Invalid plan for " + strategy);
    const respond = strategy === "balanced" || strategy === "overspending";
    game = finish({
      ...running,
      actions: decisionsFor(running).map(() => respond),
    });
    if (process.env.TRACE && count === 1 && game.day % 365 === 0)
      console.log(strategy, game.day, game.capital, game.approval);
    game = nextDay(game);
  }
  return game;
}
const count = Number(process.argv[2] ?? 4);
if (!Number.isSafeInteger(count) || count < 1)
  throw new Error("Supply a positive number of seeds");
for (const difficulty of ["Realistic", "Relaxed"] as const) {
  const random = randomStream(2026);
  const results = strategies.map((strategy) => ({
    strategy,
    survived: 0,
    first: 0,
    gradeA: 0,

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
