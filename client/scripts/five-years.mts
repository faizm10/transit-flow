// Five game years under the current /play rules, from the first service day.
// Writes the figures quoted in the blog post at /blog/five-years.
import { writeFileSync } from "node:fs";
import {
  begin,
  decisionsFor,
  finish,
  newCareer,
  nextDay,
  quote,
  score,
  type Career,
} from "../lib/game/career";
import { anniversary, dateLabel } from "../lib/game/calendar";
import { costs } from "../lib/game/costs";
import type { Service } from "../lib/game/economy";
import { customLine, opportunities } from "../lib/game/lines";
import { place } from "../lib/game/places";
import { randomStream } from "../lib/operations";

const years = 5;
const lastDay = anniversary(years) - 1;
const seeds: number[] = [];
const random = randomStream(2027);
for (let i = 0; i < 8; i++) seeds.push(Math.floor(random() * 4294967296));

const byDemand = [...opportunities].sort((a, b) => b.demand - a.demand);
const train: Service = {
  ...customLine(
    [
      place(43.6453, -79.3806, "Downtown"),
      place(43.7, -79.4, "Midtown"),
      place(43.7615, -79.4111, "North York"),
    ],
    undefined,
    true,
  )!,
  name: "Downtown ↔ North York",
  headway: 30,
};

// Review the plan every 90 days. Add a suggested route when it leaves the
// reserve intact and its forecast adds at least $100 a day.
function addBuses(game: Career, reserve: number) {
  let current = game;
  for (const line of byDemand) {
    if (current.lines.some((s) => s.id === line.id)) continue;
    const candidate = { ...current, lines: [...current.lines, line] };
    const q = quote(candidate);
    if (q.capital.total > current.capital - reserve) continue;
    if (current.lines.length && q.balance - quote(current).balance < 100)
      continue;
    current = candidate;
  }
  return current;
}
const plans = {
  "One bus route": (g: Career) =>
    g.lines.length ? g : { ...g, lines: [byDemand[0]] },
  "Bus network": (g: Career) =>
    g.day === 1 || g.day % 90 === 0 ? addBuses(g, 1500000) : g,
  "One downtown train": (g: Career) =>
    g.lines.length ? g : { ...g, lines: [train] },
};

function play(seed: number, plan: (g: Career) => Career) {
  let game = newCareer("Realistic", seed, "go");
  let year = 1,
    rides = 0,
    onTime = 0,
    wait = 0,
    days = 0,
    profit = 0;
  const purchases: { day: number; date: string; line: string }[] = [];
  const annual = [];
  for (;;) {
    const planned = plan(game);
    for (const line of planned.lines)
      if (!game.lines.some((s) => s.id === line.id))
        purchases.push({
          day: game.day,
          date: dateLabel(game.day),
          line: line.name,
        });
    const running = begin(planned);
    if (running.phase !== "run") throw new Error("Invalid plan");
    game = finish({
      ...running,
      actions: decisionsFor(running).map(() => true),
    });
    const report = game.history.at(-1)!;
    rides += report.gross;
    profit += report.balance;
    onTime += report.reliability;
    wait += report.wait;
    days++;
    const over = game.phase === "over";
    if (over || game.day === anniversary(year) - 1) {
      annual.push({
        year,
        days,
        cash: Math.round(game.capital),
        rides,
        profit: Math.round(profit),
        onTime: onTime / days,
        wait: wait / days,
        approval: game.approval,
        lines: game.lines.length,
      });
      year++;
      rides = profit = onTime = wait = days = 0;
    }
    if (over || game.day === lastDay) break;
    game = nextDay(game);
  }
  return {
    seed,
    survived: game.phase !== "over",
    day: game.day,
    cash: Math.round(game.capital),
    newRides: game.lifetimeRides,
    approval: game.approval,
    score: score(game),
    purchases,
    annual,
  };
}

const results = Object.entries(plans).map(([name, plan]) => ({
  name,
  runs: seeds.map((seed) => play(seed, plan)),
}));
const output = {
  start: dateLabel(1),
  end: dateLabel(lastDay),
  days: lastDay,
  // Context only: the game does not charge these to build a train line.
  stationBenchmark: costs.station.value,
  results,
};
writeFileSync(
  "lib/game/fiveYears.json",
  JSON.stringify(output, null, 2) + "\n",
);
for (const { name, runs } of results) {
  console.log("\n" + name, "· survived", runs.filter((r) => r.survived).length);
  console.table(
    runs.map(({ annual, purchases, ...r }) => ({
      ...r,
      lines: annual.at(-1)!.lines,
    })),
  );
  console.table(runs[0].annual);
  console.log(runs[0].purchases);
}
