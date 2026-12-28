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
import { place, trainStations } from "../lib/game/places";
import type { GapEndpoint } from "../lib/networkGaps";
import { randomStream } from "../lib/operations";

const years = 5;
const lastDay = anniversary(years) - 1;
const seeds: number[] = [];
const random = randomStream(2027);
for (let i = 0; i < 8; i++) seeds.push(Math.floor(random() * 4294967296));

const byDemand = [...opportunities].sort((a, b) => b.demand - a.demand);
const line = (
  name: string,
  points: [lat: number, lon: number, name: string][],
): Service => ({
  ...customLine(points.map(([lat, lon, stop]) => place(lat, lon, stop)))!,
  name,
  headway: 30,
});
const station = (name: string) => trainStations.find((s) => s.name === name)!;
const trainLine = (name: string, stops: GapEndpoint[]): Service => ({
  ...customLine(stops, undefined, true)!,
  name,
  headway: 30,
});
// Busy Toronto and Mississauga streets a player can find with the Homes layer.
const streets = [
  line("Yonge", [
    [43.6453, -79.3806, "Union"],
    [43.67, -79.387, "Bloor"],
    [43.7, -79.4, "Eglinton"],
    [43.73, -79.404, "Lawrence"],
    [43.7615, -79.4111, "North York"],
  ]),
  line("Bloor West", [
    [43.6655, -79.41, "Annex"],
    [43.65, -79.48, "High Park"],
    [43.645, -79.52, "Islington"],
  ]),
  line("Mississauga ↔ Islington", [
    [43.593, -79.642, "City Centre"],
    [43.62, -79.6, "Dixie"],
    [43.645, -79.52, "Islington"],
  ]),
  line("Finch", [
    [43.78, -79.415, "Yonge"],
    [43.755, -79.5, "Keele"],
    [43.74, -79.59, "Humber"],
  ]),
];
const trains = [
  trainLine("Union ↔ Exhibition train", [
    station("Union Station GO"),
    station("Exhibition GO"),
  ]),
  trainLine("Union ↔ Bloor train", [
    station("Union Station GO"),
    station("Bloor GO"),
  ]),
];
// Busy places the TTC doesn't reach, for careers that include it. Other local
// operators, such as MiWay and HSR, are still missing from the model.
const suburbs = [
  line("Hamilton east", [
    [43.257, -79.87, "Downtown"],
    [43.25, -79.83, "Sherman"],
    [43.235, -79.77, "Stoney Creek"],
  ]),
  line("Hamilton Mountain", [
    [43.257, -79.87, "Downtown"],
    [43.23, -79.875, "Mohawk"],
    [43.205, -79.89, "Rymal"],
  ]),
  line("Hamilton west", [
    [43.257, -79.87, "Downtown"],
    [43.26, -79.92, "McMaster"],
  ]),
  line("Mississauga east", [
    [43.593, -79.642, "City Centre"],
    [43.59, -79.6, "Cooksville"],
  ]),
  streets[2],
  line("Richmond Hill ↔ Markham", [
    [43.78, -79.415, "Yonge"],
    [43.84, -79.38, "Leslie"],
    [43.856, -79.337, "Unionville"],
  ]),
  line("Oshawa north", [
    [43.897, -78.865, "Downtown"],
    [43.92, -78.87, "Rossland"],
  ]),
];
const suburbanTrain = trainLine("Erindale ↔ Cooksville train", [
  station("Erindale GO"),
  station("Cooksville GO"),
]);
// The first version of this experiment ran this line without paying to build.
const northYork = trainLine("Downtown ↔ North York", [
  place(43.6453, -79.3806, "Downtown"),
  place(43.7, -79.4, "Midtown"),
  place(43.7615, -79.4111, "North York"),
]);

// Review the plan every 90 days. Add a line when it leaves the
// reserve intact and its forecast adds at least $100 a day.
function expand(game: Career, options: Service[], reserve = 1500000) {
  let current = game;
  for (const line of options) {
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
// Repeat the plan that works without the TTC, whatever the forecast says.
function copy(game: Career, options: Service[]) {
  let current = game;
  for (const line of options) {
    if (current.lines.some((s) => s.id === line.id)) continue;
    const candidate = { ...current, lines: [...current.lines, line] };
    if (quote(candidate).capital.total <= current.capital - 1500000)
      current = candidate;
  }
  return current;
}
const review = (g: Career) => g.day === 1 || g.day % 90 === 0;
const plans = [
  {
    name: "Suggested buses",
    ttc: false,
    plan: (g: Career) => (review(g) ? expand(g, byDemand) : g),
  },
  {
    name: "Busy streets",
    ttc: false,
    plan: (g: Career) => (review(g) ? expand(g, [...streets, ...trains]) : g),
  },
  {
    name: "Busy streets",
    ttc: true,
    plan: (g: Career) => (review(g) ? copy(g, streets) : g),
  },
  {
    name: "Around the TTC",
    ttc: true,
    plan: (g: Career) =>
      review(g) ? expand(g, [...suburbs, suburbanTrain]) : g,
  },
];

function play(seed: number, ttc: boolean, plan: (g: Career) => Career) {
  let game = newCareer("Realistic", seed, "go", ttc);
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
    date: dateLabel(game.day),
    cash: Math.round(game.capital),
    newRides: game.lifetimeRides,
    approval: game.approval,
    score: score(game),
    purchases,
    annual,
  };
}

const results = plans.map(({ name, ttc, plan }) => ({
  name,
  ttc,
  runs: seeds.map((seed) => play(seed, ttc, plan)),
}));
const buildCost = (service: Service) =>
  quote({ ...newCareer("Realistic", 1, "go"), lines: [service] }).capital
    .building.total;
const output = {
  start: dateLabel(1),
  end: dateLabel(lastDay),
  days: lastDay,
  stationCost: costs.station.value,
  trackPerKm: costs.newTrack.value,
  northYorkBuild: buildCost(northYork),
  firstTrainBuild: buildCost(trains[0]),
  suburbanTrainBuild: buildCost(suburbanTrain),
  results,
};
writeFileSync(
  "lib/game/fiveYears.json",
  JSON.stringify(output, null, 2) + "\n",
);
for (const { name, ttc, runs } of results) {
  console.log(
    "\n" + name,
    ttc ? "with the TTC" : "",
    "· survived",
    runs.filter((r) => r.survived).length,
  );
  console.table(
    runs.map(({ annual, purchases, ...r }) => ({
      ...r,
      lines: annual.at(-1)!.lines,
    })),
  );
  console.table(runs[0].annual);
  console.log(runs[0].purchases);
}
