import { expect, test, type Page } from "@playwright/test";

/**
 * The map page's tabs: Explore, Design, Test, Career and Share.
 *
 * None of these assertions need the map canvas. CI's headless Chromium may
 * not have WebGL, and the page must stay usable without it, so the panels are
 * what's under test here.
 */

const ROUTE = {
  id: "e2e-route",
  name: "E2E Express",
  color: "#e11d48",
  type: "train",
  createdAt: "2026-01-01T00:00:00Z",
  stops: [
    { id: "a", name: "Burlington GO", lat: 43.3406, lon: -79.8091, sequence: 1 },
    { id: "b", name: "Union Station GO", lat: 43.6453, lon: -79.3806, sequence: 2 },
  ],
  schedule: { type: "fixed", direction: "two-way", fixedDepartures: ["07:15", "07:45", "08:15"] },
};

async function seedRoutes(page: Page, routes: unknown[]) {
  await page.addInitScript((value) => {
    localStorage.setItem("transitflow_custom_routes", value);
  }, JSON.stringify(routes));
}

const steps = (page: Page) => page.getByRole("navigation", { name: "TransitFlow steps" }).filter({ visible: true });

test("the steps read Explore, Design, Test, Career, Share on desktop and mobile", async ({ page }) => {
  await page.goto("/map?mode=browse");
  const nav = steps(page);
  for (const width of [960, 390]) {
    await page.setViewportSize({ width, height: 844 });
    for (const label of ["Explore", "Design", "Test", "Career", "Share"]) {
      await expect(nav.getByRole("button", { name: new RegExp(label) })).toBeVisible();
    }
    await expect(nav.getByRole("button", { name: /Explore/ })).toHaveAttribute("aria-current", "step");
  }
});

test("Test step without routes points to Design", async ({ page }) => {
  await seedRoutes(page, []);
  await page.goto("/map?mode=test");
  await expect(page.getByRole("heading", { name: "Test your route" })).toBeVisible();
  await expect(page.getByText(/haven.t designed a route yet/)).toBeVisible();

  await page.getByRole("button", { name: "Design a route" }).click();
  await expect(page).toHaveURL(/mode=build/);
});

test("a selected GO line opens its timetable directly", async ({ page }) => {
  await page.goto("/map?mode=browse");
  await page.getByRole("button", { name: /Kitchener Line/ }).click();
  await expect(page.getByRole("button", { name: /Service patterns/ })).toHaveAttribute("aria-expanded", "false");
  await page.getByRole("button", { name: "Stops", exact: true }).click();
  await expect(page.getByRole("list", { name: "Stops in order" })).toBeVisible();
  await page.getByRole("button", { name: "Timetable", exact: true }).click();

  const timetable = page.getByRole("dialog", { name: "Schedule editor" });
  await expect(timetable.getByRole("heading", { name: "Kitchener Line" })).toBeVisible();
  await expect(timetable.getByText(/\d+ departures? · Monday/i)).toBeVisible({ timeout: 12_000 });
  await expect(timetable.getByText(/^\d{1,2}:\d{2} [AP]M$/).first()).toBeVisible();
  await timetable.getByRole("button", { name: "Stop times", exact: true }).click();
  await expect(timetable.getByRole("table", { name: "Stop times" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(timetable).not.toBeVisible();
  await expect(page.getByRole("button", { name: "Extend this line" })).toBeVisible();
});

test("Explore search finds a bus route and a station from the same field", async ({ page }) => {
  await page.goto("/map?mode=browse");
  const search = page.getByRole("searchbox", { name: "Search routes or stations" });
  await search.fill("21");
  const routes = page.getByRole("region", { name: "Matching GO routes" });
  await expect(routes.getByRole("button", { name: /21 Milton/ })).toBeVisible();

  await search.fill("Union");
  const stations = page.getByRole("region", { name: "Matching stations and stops" });
  const union = stations.getByRole("button", { name: "Union Station GO", exact: true }).first();
  await union.press("Enter");
  await expect(union).toHaveAttribute("aria-pressed", "true");
});

test("Explore opens the schedule-based simulator and its route picker", async ({ page }) => {
  await page.route("**/api/simulation?*", (route) => route.fulfill({
    json: {
      startSeconds: 21600,
      endSeconds: 64800,
      trips: [{
        trip_id: "test-trip",
        route_short_name: "KI",
        route_long_name: "Kitchener",
        route_type: 2,
        color: "#00853e",
        source: "gotransit",
        shape: [[-79.38, 43.65], [-79.41, 43.69]],
        stops: [
          { t: 21600, lat: 43.65, lon: -79.38, shapeFrac: 0, stop_name: "Union Station GO" },
          { t: 25200, lat: 43.69, lon: -79.41, shapeFrac: 1, stop_name: "Kitchener GO" },
        ],
        start_stop_name: "Union Station GO",
        end_stop_name: "Kitchener GO",
        start_time: "06:00",
        end_time: "07:00",
        departSec: 21600,
        arriveSec: 25200,
      }],
    },
  }));
  await page.goto("/map?mode=browse");
  await page.getByRole("searchbox", { name: "Search routes or stations" }).fill("Union Station");
  await expect(page.getByRole("region", { name: "Matching stations and stops" })).toBeVisible();
  const simulate = page.getByRole("button", { name: "Simulate GO service" });
  await expect(simulate).toBeInViewport();
  await simulate.click();
  await expect(page.getByRole("heading", { name: "Simulate scheduled service" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Start simulation" })).toHaveAccessibleDescription(
    /Schedule-based.*Vehicle positions are simulated/,
  );
  await page.getByRole("button", { name: "Choose simulation routes" }).click();
  const picker = page.getByRole("dialog", { name: "Simulation routes" });
  const kitchener = picker.getByRole("checkbox", { name: "Kitchener", exact: true });
  await expect(kitchener).toBeChecked();
  await kitchener.uncheck();
  await expect(kitchener).not.toBeChecked();
  await kitchener.check();
  await picker.getByRole("button", { name: /^Apply/ }).click();

  await page.getByRole("button", { name: "6 AM", exact: true }).click();
  await page.getByRole("button", { name: "Start simulation" }).click();
  const scrubber = page.getByRole("slider", { name: "Simulation time" });
  await expect(scrubber).toHaveAttribute("aria-valuenow", "21600");
  await scrubber.press("ArrowRight");
  await expect(scrubber).toHaveAttribute("aria-valuenow", "21660");
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await page.getByRole("button", { name: "Pause", exact: true }).click();
});

async function mockDesignStops(page: Page) {
  await page.route("**/api/stops?*", (route) => route.fulfill({
    json: {
      stops: [
        { stop_id: "alpha", stop_name: "Alpha GO", lat: 43.65, lon: -79.39 },
        { stop_id: "bravo", stop_name: "Bravo GO", lat: 43.69, lon: -79.41 },
      ],
    },
  }));
}

test("a new bus route starts with stops and asks for a name at review", async ({ page }) => {
  await mockDesignStops(page);
  await page.goto("/map?mode=build&design=new&entry=fresh");
  await page.getByRole("button", { name: /Bus route/ }).click();
  await expect(page.getByRole("textbox", { name: "Route name" })).toHaveCount(0);
  const frequency = page.getByRole("button", { name: "Set service frequency" });
  await expect(frequency).toBeDisabled();

  const stops = page.getByRole("textbox", { name: "Search stops…" });
  await stops.fill("Alpha");
  await page.getByRole("button", { name: "Alpha GO", exact: true }).click();
  await stops.fill("Bravo");
  await page.getByRole("button", { name: "Bravo GO", exact: true }).click();
  await frequency.click();
  await page.getByRole("button", { name: /^Weekday timetable/ }).click();
  const timetable = page.getByRole("dialog", { name: "Weekday timetable" });
  await expect(timetable.getByRole("table", { name: "Weekday times by stop" })).toBeVisible();
  await timetable.getByRole("textbox", { name: "Trip 1 departure" }).fill("25:10");
  await expect(timetable.getByRole("textbox", { name: /^Trip \d+ departure$/ }).last()).toHaveValue("25:10");
  await timetable.getByRole("button", { name: "Done", exact: true }).click();
  await page.getByRole("button", { name: "Name and review" }).click();
  await expect(page.getByRole("textbox", { name: "Route name" })).toBeVisible();
});

test("a new train line starts with stations and lets users refine the track afterwards", async ({ page }) => {
  await mockDesignStops(page);
  await page.goto("/map?mode=build&design=new&entry=fresh");
  await page.getByRole("button", { name: /Train line/ }).click();
  await expect(page.getByText(/Step 2 \/ 5 · Add stops/)).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Route name" })).toHaveCount(0);
  const progress = page.getByRole("progressbar", { name: "Route design progress" });
  await expect(progress).toHaveAttribute("aria-valuenow", "2");
  await expect(progress).toHaveAttribute("aria-valuemax", "5");
  const refine = page.getByRole("button", { name: "Refine the track" });
  await expect(refine).toBeDisabled();

  const stations = page.getByRole("textbox", { name: "Search GO stations…" });
  await stations.fill("Alpha");
  await page.getByRole("button", { name: "Alpha GO", exact: true }).click();
  await expect(page.getByRole("list", { name: "1 station" })).toBeVisible();
  await stations.fill("Bravo");
  await page.getByRole("button", { name: "Bravo GO", exact: true }).click();
  const stationList = page.getByRole("list", { name: "2 stations" });
  const reorderBravo = stationList.getByRole("button", { name: "Reorder Bravo GO" });
  await reorderBravo.press("Space");
  await reorderBravo.press("ArrowUp");
  await reorderBravo.press("Escape");
  await expect(stationList.getByRole("listitem").first()).toContainText("Bravo GO");

  await stationList.getByRole("button", { name: "Remove Alpha GO" }).click();
  await expect(refine).toBeDisabled();
  await stations.fill("Alpha");
  await page.getByRole("button", { name: "Alpha GO", exact: true }).click();
  await refine.click();
  await expect(page.getByRole("button", { name: "Snap to existing rail track" })).toBeVisible();
  await page.getByRole("button", { name: "Set service frequency" }).click();
  await page.getByRole("button", { name: "Name and review" }).click();
  await expect(page.getByRole("textbox", { name: "Route name" })).toBeVisible();
});

test("Extend preserves route selection and restores a skipped base stop", async ({ page }) => {
  await page.goto("/map?mode=build&design=extend");
  await page.getByRole("textbox", { name: "Search base routes" }).fill("Kitchener");
  await page.getByRole("button", { name: /Kitchener/ }).first().click();
  await expect(page.getByRole("progressbar", { name: "Route extension progress" })).toHaveAttribute("aria-valuenow", "2");
  await expect(page.getByRole("combobox", { name: "Base branch" })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Start extension from stop/ })).toBeEnabled();
  const baseStops = page.getByRole("list", { name: "Base stops" });
  const firstSkip = baseStops.getByRole("button", { name: /^Skip / }).first();
  await firstSkip.click();
  await expect(baseStops.getByRole("button", { name: /^Keep / })).toHaveCount(1);
  await page.getByRole("button", { name: "Restore all", exact: true }).click();
  await expect(baseStops.getByRole("button", { name: /^Keep / })).toHaveCount(0);
});

test("the Stations tab edits, persists, and removes a saved station", async ({ page }) => {
  await page.addInitScript(() => {
    if (localStorage.getItem("transitflow_custom_stations") === null) {
      localStorage.setItem("transitflow_custom_stations", JSON.stringify([
        { id: "example", name: "Example Station", code: "EX", type: "train", lat: 43.65, lon: -79.38, createdAt: "2026-01-01" },
      ]));
    }
  });
  await page.goto("/map?mode=build&design=stations");
  await page.getByRole("button", { name: "Edit Example Station" }).click();
  await page.getByRole("textbox", { name: "Station name" }).fill("Updated Station");
  await page.getByRole("textbox", { name: "Code", exact: true }).fill("UP");
  await page.getByRole("button", { name: "Save changes" }).click();
  await page.reload();
  await expect(page.getByRole("list", { name: "Saved stations" })).toContainText("Updated Station");
  await page.getByRole("button", { name: "Delete Updated Station" }).click();
  await expect(page.getByRole("heading", { name: "No custom stations yet" })).toBeVisible();
});

test("Share without routes explains what to do", async ({ page }) => {
  await seedRoutes(page, []);
  await page.goto("/map?mode=browse");
  await steps(page).getByRole("button", { name: /Share/ }).click();
  await expect(page.getByText("Nothing to share yet. Design a route first.").filter({ visible: true })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: /Browse community designs/ })).toBeVisible();
});

test("a saved route can be tested and its network impact checked", async ({ page }) => {
  await seedRoutes(page, [ROUTE]);
  await page.goto("/map?mode=test");

  await expect(page.getByRole("radio", { name: /E2E Express/ })).toBeVisible();
  await page.getByRole("button", { name: /Check network impact/ }).click();

  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("heading", { name: /What does E2E Express change/ })).toBeVisible();
  await dialog.getByRole("button", { name: "Run analysis" }).click();

  // The report runs in a worker; the dialog stays interactive meanwhile.
  await expect(dialog.getByText("Journeys faster")).toBeVisible({ timeout: 20_000 });
  await expect(dialog.getByText(/Travel options, not passengers/)).toBeVisible();
});

test("saved route actions are grouped in one menu", async ({ page }) => {
  await seedRoutes(page, [ROUTE]);
  await page.goto("/map?mode=browse");
  await page.getByRole("tab", { name: /Mine/ }).click();
  await page.getByRole("button", { name: "Actions for E2E Express" }).click();
  for (const item of ["Try a journey", "Check network impact", "Share to community", "Delete"]) {
    await expect(page.getByRole("menuitem", { name: item })).toBeVisible();
  }
});

test("VIA Rail can be switched on from the Feeds tab", async ({ page }) => {
  await page.goto("/map?mode=browse");
  await page.getByRole("tab", { name: /Feeds/ }).click();

  const toggle = page.getByRole("checkbox", { name: "Show VIA Rail on map" });
  await expect(toggle).not.toBeChecked();
  await expect(page.getByRole("button", { name: "Delete VIA Rail" })).toHaveCount(0);

  const payload = page.waitForResponse(/\/viarail\/derived\/feed\.json$/);
  await toggle.check();
  expect((await payload).ok()).toBe(true);
  await expect(toggle).toBeChecked();
});

test("phones get a bottom tab bar and a bottom-sheet panel", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await seedRoutes(page, [ROUTE]);
  await page.goto("/map?mode=test");

  const nav = steps(page);
  const navBox = await nav.boundingBox();
  expect(navBox && navBox.y + navBox.height).toBeGreaterThan(800);

  const panel = page.getByRole("heading", { name: "Test your route" });
  const panelBox = await panel.boundingBox();
  expect(panelBox && navBox && panelBox.y < navBox.y).toBeTruthy();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test("career mode shares the map page and its old address still works", async ({ page }) => {
  await seedRoutes(page, [ROUTE]);
  await page.goto("/play");
  await expect(page).toHaveURL(/\/map\?mode=career$/);
  const tab = (name: string) => steps(page).getByRole("button", { name });
  await expect(tab("Career")).toHaveAttribute("aria-current", "step");
  await page.getByRole("button", { name: "New career" }).click();
  await expect(page.getByText(/Day 1 \/ Plan/)).toBeVisible();

  // Both saves are still there after a trip to the sandbox and back.
  await tab("Explore").click();
  await page.getByRole("tab", { name: /Mine/ }).click();
  await expect(page.getByRole("button", { name: "Actions for E2E Express" })).toBeVisible();
  await tab("Test").click();
  await expect(page.getByRole("heading", { name: "Test your route" })).toBeVisible();
  await page.goBack();
  await expect(tab("Explore")).toHaveAttribute("aria-current", "step");
  await page.goBack();
  await expect(tab("Career")).toHaveAttribute("aria-current", "step");
  await page.getByRole("button", { name: /Continue · Day 1/ }).click();
  await expect(page.getByText(/Day 1 \/ Plan/)).toBeVisible();
});

test("leaving Design asks before discarding an unsaved route", async ({ page }) => {
  await mockDesignStops(page);
  await page.goto("/map?mode=browse");
  const tab = (name: string) => steps(page).getByRole("button", { name });
  const ask = page.getByRole("dialog", { name: "Discard unsaved changes?" });

  // Nothing to lose yet, so there is nothing to ask.
  await tab("Design").click();
  await page.getByRole("button", { name: /Bus route/ }).click();
  await tab("Test").click();
  await expect(page.getByRole("heading", { name: "Test your route" })).toBeVisible();
  await page.goBack();

  await page.getByRole("button", { name: /Bus route/ }).click();
  await page.getByRole("textbox", { name: "Search stops…" }).fill("Alpha");
  await page.getByRole("button", { name: "Alpha GO", exact: true }).click();
  const stop = page.getByRole("button", { name: "Remove Alpha GO" });
  await expect(stop).toBeVisible();

  await tab("Career").click();
  await ask.getByRole("button", { name: "Keep editing" }).click();
  await expect(stop).toBeVisible();
  await page.goBack();
  await ask.getByRole("button", { name: "Keep editing" }).click();
  await expect(stop).toBeVisible();
  await expect(page).toHaveURL(/mode=build/);

  await tab("Career").click();
  await ask.getByRole("button", { name: "Discard" }).click();
  await expect(page.getByRole("heading", { name: "Career mode" })).toBeVisible();
});

test("the side panel hides to show the whole map and keeps a draft", async ({ page }) => {
  await mockDesignStops(page);
  await page.goto("/map?mode=build&design=new");
  await page.getByRole("button", { name: /Bus route/ }).click();
  await page.getByRole("textbox", { name: "Search stops…" }).fill("Alpha");
  await page.getByRole("button", { name: "Alpha GO", exact: true }).click();
  const stop = page.getByRole("button", { name: "Remove Alpha GO" });
  const hide = page.getByRole("button", { name: "Hide panel" });
  const show = page.getByRole("button", { name: "Show panel" });

  await hide.click();
  await expect(stop).toBeHidden();
  const canvas = await page.locator(".canvas").boundingBox();
  expect(canvas?.width).toBe(page.viewportSize()?.width);
  await show.press("Enter");
  await expect(stop).toBeVisible();

  // Career has the same button, and changing tabs brings the panel back.
  await page.goto("/map?mode=career");
  const title = page.getByRole("heading", { name: "Career mode" });
  await expect(title).toBeVisible();
  await hide.click();
  await expect(title).toBeHidden();
  await steps(page).getByRole("button", { name: "Test" }).click();
  await expect(page.getByRole("heading", { name: "Test your route" })).toBeVisible();
});
