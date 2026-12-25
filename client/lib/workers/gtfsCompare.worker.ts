/** Runs feed comparison off the main thread. See lib/gtfsCompare/. */

import { diffFeeds } from "../gtfsCompare/diff";
import { summarizeFeed } from "../gtfsCompare/summarize";
import type { CompareMessage, CompareRequest } from "../gtfsCompare/types";

const post = (message: CompareMessage) => self.postMessage(message);

async function handle(request: CompareRequest): Promise<void> {
  if (request.type === "diff") {
    post({ type: "diff", diff: diffFeeds(request.oldFeed, request.newFeed) });
    return;
  }
  let lastPct = -1;
  const summary = await summarizeFeed(request.file, (fraction) => {
    const pct = Math.floor(fraction * 100);
    if (pct === lastPct) return;
    lastPct = pct;
    post({ type: "progress", pct });
  });
  post({ type: "summary", summary });
}

self.onmessage = (e: MessageEvent<CompareRequest>) => {
  handle(e.data).catch((err: unknown) => {
    post({ type: "error", message: err instanceof Error ? err.message : "This feed could not be read." });
  });
};
