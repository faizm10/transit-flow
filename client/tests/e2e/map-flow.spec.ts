import { expect, test, type Page } from "@playwright/test";

/**
 * The map page's main flow: Explore → Design → Test → Share.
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

test("the steps read Explore, Design, Test, Share on desktop and mobile", async ({ page }) => {
  await page.goto("/map?mode=browse");
  const nav = steps(page);
  for (const width of [960, 390]) {
    await page.setViewportSize({ width, height: 844 });
    for (const label of ["Explore", "Design", "Test", "Share"]) {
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
  await timetable.getByRole("button", { name: "Close timetable" }).click();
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
  await expect(page.getByRole("dialog", { name: "Simulation routes" })).toBeVisible();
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
