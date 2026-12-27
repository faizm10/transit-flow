import assert from "node:assert/strict";
import { costs, adjust } from "../../lib/game/costs";
import {
  annual,
  cycle,
  fleetNeeded,
  retention,
  ridership,
  investment,
  serviceCost,
  incremental,
  trainPrice,
} from "../../lib/game/economy";
import {
  newCareer,
  quote,
  finish,
  nextYear,
  begin,
  canBuildRail,
  buildRail,
  railShare,
  grade,
  score,
  prepareDay,
} from "../../lib/game/career";
import {
  opportunities,
  customLine,
  rail,
  scheduled,
} from "../../lib/game/lines";

for (const item of Object.values(costs))
  assert.ok(
    item.unit &&
      item.year === 2026 &&
      item.source.startsWith("https://") &&
      item.confidence &&
      item.value > 0,
  );
assert.equal(Math.round(adjust(3424000, 2016)), 4507645);
assert.equal(costs.fare.value, 7.54);
assert.equal(costs.support.value, 14.93);
const game = newCareer("Realistic", 1);
game.lines = [opportunities[0]];
const s = game.lines[0],
  q = quote(game);
assert.equal(cycle(s), 130);
assert.deepEqual(fleetNeeded(s), { scheduled: 3, spares: 1, total: 4 });
assert.equal(q.capital.total, 4200000);
assert.equal(q.expenses, 2502500);
assert.equal(q.rows[0].gross, 586);
assert.equal(q.net, 137500);
assert.equal(q.revenue, 1036750);
assert.equal(q.balance, 2084250);
assert.equal(annual(2), 625);
assert.equal(incremental(500, 1), 0);
assert.equal(investment([s], q.capital.assets).total, 0);
assert.equal(serviceCost({ ...s, tollKm: 10 }).access, 150000);
assert.equal(annual(32), 10000);
assert.equal(scheduled(s, "#fff").length, 32);
assert.equal(customLine(s.stops)?.demand, s.demand);
assert.equal(customLine([]), null);
assert.equal(customLine([s.stops[0], s.stops[0]]), null);
const upgraded = { ...s, terminal: true, priority: true };
assert.ok(serviceCost(upgraded).total < q.expenses);
assert.equal(
  investment([upgraded], q.capital.assets).total,
  costs.terminal.value + costs.priority.value,
);
const rides = (changes: Partial<typeof s>, fare = 7.54, reliability = 1) =>
  ridership({ ...s, ...changes }, fare, reliability, 1);
for (const n of [
  rides({ demand: 10 }),
  rides({ minutes: 90 }),
  rides({ transfers: 0 }),
  rides({}, 10),
  rides({}, 7.54, 0.5),
])
  assert.ok(n < rides({}));
assert.ok(rides({ headway: 30 }) > rides({}));
assert.ok(
  rides({ headway: 15 }) - rides({ headway: 30 }) <
    rides({ headway: 30 }) - rides({}),
);
assert.ok(retention(1, 1, false) < retention(1, 0.7, false));
assert.ok(retention(1, 0.7, true) < 1);
const results = finish(begin(game));
assert.deepEqual(results, finish(begin(game)));
const firstReport = results.history[0];
const second = nextYear(results);
assert.equal(
  second.operating,
  3640000 + firstReport.net * 10 + results.approval * 6000,
);
assert.equal(
  second.capital,
  results.capital + 3500000 + results.approval * 52000 + firstReport.net * 7,
);
assert.equal(second.tutorial, false);
const matched = customLine([...s.stops].reverse())!;
assert.ok(finish(begin({ ...game, lines: [matched] })).history[0].request);
assert.equal(results.capital, game.capital - q.capital.total);
assert.equal(
  results.history[0].balance,
  game.operating + results.history[0].revenue - q.expenses,
);
const response = { ...begin(game), actions: [true, true] };
const day = prepareDay(response);
day.advance(28800);
assert.deepEqual(finish(response, day), finish(response));
assert.equal(finish(response).history[0].response, 6900);
assert.ok(
  finish(response).history[0].reliability > results.history[0].reliability,
);
assert.ok(newCareer("Relaxed", 1).capital > game.capital);
assert.equal(begin({ ...game, capital: 0 }).phase, "plan");
const poor = finish(begin({ ...game, operating: 0 }));
assert.equal(poor.strikes, 1);
assert.equal(finish(begin(nextYear(poor))).strikes, 0);
assert.equal(
  finish(begin({ ...game, strikes: 2, operating: 0 })).phase,
  "over",
);
assert.equal(
  nextYear({ ...poor, strikes: 2, lines: [s, opportunities[1]] }).lines.length,
  1,
);
assert.ok(!canBuildRail(game));
const qualified = {
  ...nextYear(results),
  year: 5,
  approval: 80,
  capital: 50000000,
  history: Array(4).fill(results.history[0]),
};
assert.ok(canBuildRail(qualified));
assert.ok(!canBuildRail({ ...qualified, approval: 60 }));
assert.ok(!canBuildRail({ ...qualified, history: [] }));
assert.ok(!canBuildRail({ ...qualified, capital: 0 }));
const construction = buildRail(qualified);
assert.equal(construction.opening, 8);
assert.equal(railShare, Math.round(trainPrice * 3 * 0.2));
assert.equal(quote(construction).capital.total, 0);
assert.equal(begin({ ...game, lines: [rail] }).phase, "plan");
const opening = nextYear({ ...construction, phase: "results", year: 7 });
assert.equal(opening.lines.at(-1)?.id, rail.id);
assert.equal(
  quote(opening).railGrant,
  Math.round(serviceCost(rail).total * 0.8),
);
const end = nextYear({ ...results, year: 10 });
assert.equal(end.phase, "ending");
assert.equal(score({ ...end, opening: 9 }), score(end) + 44);
assert.equal(score({ ...end, strikes: 1 }), score(end) - 15);
assert.equal(
  grade({
    ...end,
    approval: 100,
    history: [{ ...firstReport, net: 10000000 }],
  }),
  "A",
);
assert.equal(grade({ ...end, approval: 50 }), "D");
assert.equal(nextYear(end).year, 11);
console.log("Economy, decisions, recovery, rail and ending checks passed");
