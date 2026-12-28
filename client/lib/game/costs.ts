// November 2026 CAD. All inputs and derived prices carry their own provenance.
const plan =
  "https://assets.metrolinx.com/image/upload/v1786730425/Documents/corporate/2026-27_Metrolinx_Business_Plan_EN.pdf#page=15";
const rer =
  "https://stevemunro.ca/wp-content/uploads/2022/12/go_rer_initial_business_case_en.pdf";
const ttc =
  "https://www.toronto.ca/wp-content/uploads/2026/03/95c0-2026-Public-Book-TTC-V1.pdf#page=4";
const fleet = "https://www.nfigroup.com/node/21726/pdf";
const rules =
  "https://github.com/faizm10/transit-flow/blob/main/docs/research/game-economy.md";
export const cpiSource =
  "https://www150.statcan.gc.ca/t1/tbl1/en/tv.action?pid=1810000401";
export const novemberCpi = {
  2014: 125.4,
  2016: 128.6,
  2018: 133.5,
  2019: 136.4,
  2023: 158.8,
  2025: 165.4,
  2026: 169.3,
};
type Year = keyof typeof novemberCpi;
type Confidence = "high" | "medium" | "low";
export function adjust(amount: number, year: Year) {
  return (amount * novemberCpi[2026]) / novemberCpi[year];
}
function price(
  value: number,
  unit: string,
  source: string,
  confidence: Confidence,
  description: string,
  range?: [number, number],
) {
  return { value, unit, year: 2026, source, confidence, description, range };
}
function historical(
  original: number,
  year: Year,
  unit: string,
  source: string,
  description: string,
) {
  return {
    ...price(
      Math.round(adjust(original, year)),
      unit,
      source,
      "medium",
      description,
    ),
    original,
    originalYear: year,
  };
}
const fare = 613900000,
  subsidy = 1215200000,
  trips = 81400000;
// Ontario's $730M Bowmanville extension adds about 20 km and four stations.
// Remove the stations at the benchmark used below, leaving track and bridges.
const bloomington = 82400000;
const bowmanvilleTrack =
  (adjust(730000000, 2023) - 4 * adjust(bloomington, 2016)) / 20;
export const costs = {
  expenses: price(
    2098100000,
    "CAD/year",
    plan,
    "high",
    "Metrolinx operating budget",
  ),
  revenue: price(fare, "CAD/year", plan, "high", "Budgeted fares"),
  subsidy: price(
    subsidy,
    "CAD/year",
    plan,
    "high",
    "Provincial operating support",
  ),
  rides: price(
    trips,
    "GO and UP trips/year",
    plan,
    "high",
    "Budgeted ridership",
  ),
  fare: price(
    Math.round((100 * fare) / trips) / 100,
    "CAD/ride",
    plan,
    "medium",
    "Blended budget fare per ride",
  ),
  support: price(
    Math.round((100 * subsidy) / trips) / 100,
    "CAD/ride",
    plan,
    "medium",
    "System subsidy per ride, for context",
  ),
  articulated: historical(
    75000000 / 50,
    2025,
    "CAD/bus",
    fleet,
    "Ottawa 60-foot diesel order, comparator only",
  ),
  coach: price(
    1050000,
    "CAD/coach",
    fleet,
    "low",
    "Highway coach estimate below articulated bus benchmark",
    [800000, 1500000],
  ),
  double: historical(
    1000000,
    2019,
    "CAD/bus",
    "https://dailyhive.com/vancouver/translink-double-decker-bus-service-launch-october-2019",
    "Vancouver double-decker proxy",
  ),
  coachRail: historical(
    428000000 / 125,
    2016,
    "CAD/car",
    "https://globalnews.ca/news/2860117/metrolinx-orders-428m-worth-of-rail-cars-from-bombardier/",
    "GO bi-level order",
  ),
  locomotive: historical(
    7000000,
    2014,
    "CAD/engine",
    "https://assets.metrolinx.com/image/upload/Documents/Metrolinx/CPG-PGM-RPT-245_HydrailFeasibilityReport_R1.pdf#page=124",
    "Diesel reference before study discount",
  ),
  garage: historical(
    24000000,
    2016,
    "CAD/facility",
    "https://news.ontario.ca/en/release/36071/new-go-bus-facility-opens-in-hamilton",
    "Hamilton GO facility benchmark",
  ),
  station: historical(
    bloomington,
    2016,
    "CAD/station",
    "https://news.ontario.ca/en/release/44090/ontario-building-more-transit-for-york-region-families-with-new-go-station",
    "Bloomington contract benchmark",
  ),
  newTrack: price(
    Math.round(bowmanvilleTrack / 100000) * 100000,
    "CAD/km of new track",
    "https://www.cbc.ca/news/canada/toronto/bowmanville-go-train-expansion-1.6877350",
    "low",
    "Bowmanville extension budget less four benchmark stations",
  ),
  terminal: historical(
    6500000,
    2016,
    "CAD/upgrade",
    "https://news.ontario.ca/en/release/36321/improvements-completed-at-square-one-go-bus-terminal",
    "Square One upgrade proxy",
  ),
  priority: price(
    3500000,
    "CAD/corridor",
    rules,
    "low",
    "Estimated queue jumps and signal priority",
    [1500000, 6500000],
  ),
  busHour: price(
    210,
    "CAD/bus hour",
    ttc,
    "low",
    "GO proxy between variable running and TTC system costs",
    [150, 286],
  ),
  trainHour: price(
    Math.round(adjust((9.03 + 14.11 + 44 / 4) * 45, 2014)),
    "CAD/train hour",
    rer + "#page=128",
    "low",
    "Diesel, maintenance and crews for twelve cars",
    [1500, 3000],
  ),
  track: price(
    Math.round(adjust(9 / 4, 2014) * 100) / 100,
    "CAD/train km",
    rer + "#page=175",
    "low",
    "System user-charge proxy for an access slot",
    [1, 6],
  ),
  toll: price(
    1.5,
    "CAD/bus km",
    "https://407etr.com/en/rate-chart-heavy",
    "low",
    "407 ETR heavy single unit estimate, agency discount unknown",
    [1.13, 2.18],
  ),
  spare: price(
    900,
    "CAD/dispatch",
    rules,
    "low",
    "Estimated additional driver and vehicle hours",
    [600, 1500],
  ),
  response: price(
    6000,
    "CAD/response",
    rules,
    "low",
    "Estimated incident response and crew callout",
    [3000, 12000],
  ),
};
export type CostKey = keyof typeof costs;
