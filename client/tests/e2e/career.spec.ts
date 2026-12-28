import { expect, test } from "@playwright/test";

test("a tile-free career reaches day two and resumes separately from sandbox routes", async ({
  page,
}) => {
  await page.route(/^https:\/\/[^/]*\.mapbox\.com\//, (r) => r.abort());
  await page.goto("/play");
  await expect(page.getByText("Street map unavailable")).toBeVisible({
    timeout: 18000,
  });
  await page.getByRole("button", { name: "New career" }).click();
  await page.getByRole("button", { name: /Add Confederation/ }).click();
  await page.getByRole("button", { name: "Run day" }).click();
  await page.getByRole("button", { name: "Skip day" }).click();
  await expect(
    page.getByRole("heading", { name: "Day 1 results" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Plan day 2" }).click();
  await expect(page.getByText(/Day 2 \/ Plan/)).toBeVisible();
  await page.reload();
  await page.getByRole("button", { name: /Continue · Day 2/ }).click();
  await expect(page.getByText(/Day 2 \/ Plan/)).toBeVisible();
  await expect(
    page.getByText(/Confederation ↔ Streetsville · 60 min/),
  ).toBeVisible();
  expect(
    await page.evaluate(() =>
      localStorage.getItem("transitflow_custom_routes"),
    ),
  ).toBeNull();
});

test("first-day guide and priced decisions work on a phone with reduced motion", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
  await page.clock.install();
  await page.goto("/play");
  const button = (name: string | RegExp) => page.getByRole("button", { name });
  await button("New career").click();
  await button(/Add Confederation/).press("Enter");
  await expect(page.locator("details.line[open] > summary")).toBeFocused();
  await button("Skip tutorial").press("Enter");
  await page.getByTitle("Unit price · Details").press("Enter");
  await expect(page.getByRole("dialog")).toContainText("Highway coach");
  await page.keyboard.press("Escape");
  await button("Run day").click();
  await expect(button("Skip tutorial")).toHaveCount(0);
  await page.clock.fastForward(26000);
  await expect(
    page.getByRole("region", { name: "Incident response" }),
  ).toBeFocused();
  await button("Dispatch a spare").press("Enter");
  await expect(page.getByText(/Next decision/)).toBeVisible();
  await page.clock.fastForward(92000);
  await button("Clear snow").press("Enter");
  await expect(page.getByTitle("Responses · Details")).toHaveText("$6,900");
  await page.clock.fastForward(72000);
  await expect(
    page.getByRole("heading", { name: "Day 1 results" }),
  ).toBeVisible();
  await expect(page.getByTitle("Incident response · Details")).toHaveText(
    "-$6,900",
  );
  expect(
    await page
      .locator(".metrics,.desk .scroll,.desk footer")
      .evaluateAll((areas) =>
        areas.every((area) => area.scrollWidth <= area.clientWidth),
      ),
  ).toBe(true);
});

test("a custom bus earns daily fares and keeps an edited interval", async ({
  page,
}) => {
  await page.route(/^https:\/\/[^/]*\.mapbox\.com\//, (r) => r.abort());
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/play");
  const button = (name: string | RegExp) => page.getByRole("button", { name });
  await button("New career").click();
  await button(/Bus · Create/).click();
  await page.getByLabel("Line name").fill("Airport Express");
  const search = page.getByRole("searchbox", { name: "Search bus stops" });
  async function pick(name: string) {
    await search.fill(name);
    await button(new RegExp("Add stop " + name))
      .first()
      .press("Enter");
  }
  await pick("Pearson Airport");
  await pick("Square One");
  await button("Move Square One earlier").click();
  const order = page.getByRole("list", { name: "Stops in order" });
  await expect(order.getByRole("listitem").first()).toContainText("Square One");
  await pick("Union Station Bus Terminal");
  await button("Remove Union Station Bus Terminal").click();
  await expect(page.getByText(/Road routing unavailable/)).toBeVisible();
  const fleet = page.getByTitle("Purchases · Details");
  await expect(fleet).toHaveText("$2.10M");
  const interval = page.getByLabel("Minutes between departures");
  await interval.fill("31");
  await expect(fleet).toHaveText("$3.15M");
  await button("Add to plan").click();
  await expect(page.getByText("Airport Express · 31 min")).toBeVisible();
  await interval.fill("43");
  await page.reload();
  await button(/Continue · Day 1/).click();
  await page.getByText("Airport Express · 43 min").click();
  await expect(interval).toHaveValue("43");
  await button("Run day").click();
  await button("Skip day").click();
  const closing = await page.getByTitle("Closing cash · Details").innerText();
  await button("Plan day 2").click();
  await expect(page.getByTitle("Available cash · Details")).toHaveText(closing);
  await expect(page.getByTitle("One-time purchases · Details")).toHaveText(
    "$0",
  );
  await expect(page.getByText("Airport Express · 43 min")).toBeVisible();
});

test("place train stations and bus stops offline, then fund and run both", async ({
  page,
}) => {
  await page.route(/^https:\/\/[^/]*\.mapbox\.com\//, (r) => r.abort());
  await page.goto("/play");
  const button = (name: string | RegExp) => page.getByRole("button", { name });
  await button("Start from scratch").click();
  await button("New career").click();
  for (const train of [true, false]) {
    await button(train ? /Train · Create/ : /Bus · Create/).click();
    await page.getByLabel("Line name").fill(train ? "Metro" : "Connector");
    await page.getByText("Place by coordinates").click();
    for (const lat of ["43.640", "43.664"]) {
      await page.getByLabel("Latitude").fill(lat);
      await page.getByLabel("Longitude").fill("-79.389");
      await button(train ? "Place station" : "Place bus stop").click();
    }
    if (train) await page.getByLabel("Station 1 name").fill("Lakefront");
    await page
      .getByLabel("Minutes between departures")
      .fill(train ? "17" : "23");
    await button("Add to plan").click();
  }
  await expect(page.getByText("Metro · 17 min")).toBeVisible();
  await expect(page.getByText("Connector · 23 min")).toBeVisible();
  // Both lines link the same two places, so the plan warns about the overlap.
  await expect(page.getByText(/Shares riders with Metro/)).toBeVisible();
  await button("Budget").click();
  await expect(page.getByTitle("Daily train rental · Details")).toBeVisible();
  await expect(page.getByTitle("New stations · Details")).toBeVisible();
  await expect(page.getByTitle("New track · Details")).toBeVisible();
  await expect(page.getByText(/Not enough cash to build/)).toBeVisible();
  await expect(button("Run day")).toBeDisabled();
  // Skip ahead to a career that has saved enough to build.
  await page.evaluate(() => {
    const career = JSON.parse(localStorage.getItem("transitflow.career")!);
    localStorage.setItem(
      "transitflow.career",
      JSON.stringify({ ...career, capital: 1e9 }),
    );
  });
  await page.reload();
  await button(/Continue · Day 1/).click();
  await button("Run day").click();
  await button("Skip day").click();
  await expect(
    page.getByRole("heading", { name: "Day 1 results" }),
  ).toBeVisible();
  await button("Plan day 2").click();
  await page.reload();
  await button(/Continue · Day 2/).click();
  await page.getByText("Metro · 17 min").click();
  await page
    .getByText(/^2 stops/)
    .first()
    .click();
  await expect(
    page.getByRole("list").getByText("Lakefront", { exact: true }),
  ).toBeVisible();
  await button("Remove route").first().click();
  await expect(page.getByText("Connector · 23 min")).toBeVisible();
});

test("start from scratch, pick a need zone and save a long custom line", async ({
  page,
}) => {
  await page.route(/^https:\/\/[^/]*\.mapbox\.com\//, (r) => r.abort());
  await page.goto("/play");
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await button("Start from scratch").click();
  await button("New career").click();
  await expect(button("GO bus")).toHaveCount(0);
  await expect(button("Transit need")).toHaveAttribute("aria-pressed", "true");
  await button("Homes").click();
  await expect(page.getByText("Population within 2 km")).toBeVisible();
  await button("Transit need").click();
  await page.getByText("Where is service needed?").click();
  await page.locator(".need-guide button").first().click();
  await expect(page.getByRole("listitem").first()).toContainText(
    "Union Station",
  );
  for (const code of ["PA", "00132", "02654", "02655", "00354", "00989"]) {
    await page.getByRole("searchbox").fill(code);
    await page
      .getByRole("button", { name: new RegExp("Add stop .* " + code + "$") })
      .click();
  }
  await expect(page.getByRole("listitem")).toHaveCount(7);
  await page.getByLabel("Line name").fill("Crosstown");
  await button("Add to plan").click();
  await button("Budget").click();
  await page.locator(".fare-choices button").last().click();
  await expect(page.getByTitle("Fare · Details")).toHaveText("$10");
  await button("Statistics").click();
  await expect(page.getByText("Active lines")).toContainText("1");
  await page.reload();
  await page.getByRole("button", { name: /Continue · Day 1/ }).click();
  await expect(button("GO rail")).toHaveCount(0);
  await page.getByText("Crosstown · 60 min").click();
  await page.getByText(/^7 stops/).click();
  await expect(page.locator("details.line li")).toHaveCount(7);
  await button("Budget").click();
  await expect(page.getByTitle("Fare · Details")).toHaveText("$10");
});

test("expansion map layers and the playback controls are independent", async ({
  page,
}) => {
  await page.route(/^https:\/\/[^/]*\.mapbox\.com\//, (r) => r.abort());
  await page.goto("/play");
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await button("New career").click();
  await button("GO rail").click();
  await expect(button("GO rail")).toHaveAttribute("aria-pressed", "false");
  await expect(button("GO bus")).toHaveAttribute("aria-pressed", "true");
  await button("Service").click();
  await expect(page.getByText("Weekday visits within 500 m")).toBeVisible();
  await page.getByRole("button", { name: /Add Confederation/ }).click();
  await button("Run day").click();
  await button("Pause").click();
  await button("Slower").click();
  await expect(page.getByText("180×")).toBeVisible();
  await button("Faster").click();
  await button("Resume").click();
  await button("Skip day").click();
  await expect(
    page.getByRole("heading", { name: "Day 1 results" }),
  ).toBeVisible();
});

test("fast-forward explicitly runs seven daily ledgers including a weekend", async ({
  page,
}) => {
  await page.route(/^https:\/\/[^/]*\.mapbox\.com\//, (r) => r.abort());
  await page.goto("/play");
  const button = (name: string | RegExp) => page.getByRole("button", { name });
  await button("New career").click();
  await button(/Add Confederation/).click();
  await button("Fast-forward").click();
  await button("Simulate 7 days").click();
  await expect(page.getByText("7 days simulated")).toBeVisible();
  await button("Plan day 8").click();
  await button("Statistics").click();
  await expect(page.locator(".history tbody tr")).toHaveCount(7);
});

test("the optional TTC competes for riders and survives a reload", async ({
  page,
}) => {
  await page.route(/^https:\/\/[^/]*\.mapbox\.com\//, (r) => r.abort());
  await page.goto("/play");
  const button = (name: string | RegExp) => page.getByRole("button", { name });
  const option = page.getByRole("checkbox", { name: /Include the TTC/ });
  await expect(option).not.toBeChecked();
  await option.check();
  await button("New career").click();
  await button(/Bus · Create/).click();
  await page.getByText("Place by coordinates").click();
  for (const lat of ["43.6453", "43.7615"]) {
    await page.getByLabel("Latitude").fill(lat);
    await page.getByLabel("Longitude").fill("-79.4");
    await button("Place bus stop").click();
  }
  await expect(page.getByText(/TTC takes about \d+% .*Line 1/)).toBeVisible();
  await button("Add to plan").click();
  await page.reload();
  await button(/Continue · Day 1/).click();
  await expect(page.getByText("Expand GO · TTC")).toBeVisible();
});

test("edit a GO line, run it and hand it back", async ({ page }) => {
  await page.goto("/map?mode=career");
  const button = (name: string | RegExp) => page.getByRole("button", { name });
  await button("New career").click();
  await button(/Create a bus line/).click();
  await button("Edit GO line").click();
  await page.getByRole("searchbox", { name: "Search GO bus lines" }).fill("40");
  await button("Edit 40 Hamilton / Richmond Hill").click();
  await expect(
    page.getByRole("heading", { name: "40 Hamilton / Richmond Hill" }),
  ).toBeVisible();
  await expect(page.getByText("This matches GO’s service.")).toBeVisible();

  // A stop joins the middle of the line, not the end.
  const stops = page.getByRole("list", { name: "Stops in order" });
  await expect(stops.getByRole("listitem")).toHaveCount(19);
  await page.getByRole("searchbox").fill("Oakville GO");
  await button(/^Add stop Oakville GO/)
    .first()
    .click();
  await expect(stops.getByRole("listitem")).toHaveCount(20);
  await expect(stops.getByRole("listitem").last()).not.toContainText(
    "Oakville",
  );
  await button("Reset to GO").click();
  await expect(stops.getByRole("listitem")).toHaveCount(19);
  await button("All GO lines").click();

  // Trains keep GO's track, so stopping at Bloor needs no construction.
  await button(/Create a train line/).click();
  await button("Edit Milton line").click();
  await page.getByRole("searchbox").fill("Bloor");
  await button(/^Add stop Bloor GO/).click();
  await expect(page.getByTitle("Purchases · Details")).toHaveText("$0");
  await button("Save changes").click();
  await expect(page.getByText(/Milton line · \d+ min/)).toBeVisible();
  await page.reload();
  await button(/Continue · Day 1/).click();
  await button("Run day").click();
  await button("Skip day").click();
  await button("Plan day 2").click();
  await page.getByText(/Milton line · \d+ min/).click();
  await button("Restore GO service").click();
  await expect(page.getByText(/Milton line · \d+ min/)).toHaveCount(0);

  // There is nothing to edit when starting from scratch.
  await button("Menu").click();
  await button("Start from scratch").click();
  await button("New career").click();
  await button("Replace saved career").click();
  await button(/Create a bus line/).click();
  await expect(button("Edit GO line")).toHaveCount(0);
});
