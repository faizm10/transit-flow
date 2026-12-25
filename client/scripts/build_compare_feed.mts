/**
 * Build one of the GO summaries /compare opens with, using the same code that
 * handles uploaded zips.
 *
 *   npm run build:compare-feed -- path/to/gtfs.zip 2026-08
 */

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { summarizeFeed } from "../lib/gtfsCompare/summarize";

const [zipPath, name] = process.argv.slice(2);
if (!zipPath || !name) {
  console.error("Usage: npm run build:compare-feed -- <gtfs.zip> <output name>");
  process.exit(1);
}

const started = performance.now();
const file = new File([readFileSync(zipPath) as unknown as BlobPart], basename(zipPath));
const summary = await summarizeFeed(file);
const json = JSON.stringify(summary);

const outDir = resolve("public/gotransit/compare");
mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, `${name}.json`), json);
console.log(
  `${name}: ${summary.start}-${summary.end}, ${summary.routes.length} routes, ${summary.stops.length} stops, ` +
    `days ${JSON.stringify(summary.dates)}, ${(json.length / 1024).toFixed(0)} KB, ` +
    `${((performance.now() - started) / 1000).toFixed(1)} s`
);
