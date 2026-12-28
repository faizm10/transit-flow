import { expect, test } from "@playwright/test";

test("a tile-free career reaches year two and resumes separately from sandbox routes", async ({
  page,
}) => {
  await page.route(/^https:\/\/[^/]*\.mapbox\.com\//, (r) => r.abort());
  await page.goto("/play");
  await expect(page.getByText("Street map unavailable")).toBeVisible({
    timeout: 18000,
  });
  await page.getByRole("button", { name: "New career" }).click();
  await page.getByRole("button", { name: /Add Confederation/ }).click();
  await page.getByRole("button", { name: "Run weekday" }).click();
  await page.getByRole("button", { name: "Skip day" }).click();
  await expect(
    page.getByRole("heading", { name: "Year 1 results" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Plan year 2" }).click();
  await expect(page.getByText(/Year 2 \/ Plan/)).toBeVisible();
  await page.reload();
  await page.getByRole("button", { name: /Continue · Year 2/ }).click();
  await expect(page.getByText(/Year 2 \/ Plan/)).toBeVisible();
  await expect(
    page.getByText(/Confederation ↔ Streetsville · 60 min/),
  ).toBeVisible();
  expect(
    await page.evaluate(() =>
      localStorage.getItem("transitflow_custom_routes"),
    ),
  ).toBeNull();
});

test("first-year guide and priced decisions work on a phone with reduced motion", async ({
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
  await button("Run weekday").click();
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
    page.getByRole("heading", { name: "Year 1 results" }),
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

test("a player designs a line and gets one council decision before running it", async ({
  page,
}) => {
  await page.route(/^https:\/\/[^/]*\.mapbox\.com\//, (r) => r.abort());
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/play");
  const button = (name: string | RegExp) => page.getByRole("button", { name });
  await button("New career").click();
  await button("Create line").click();
  await page.getByLabel("Line name").fill("Airport Express");
  const search = page.getByRole("searchbox", { name: "Search GO bus stops" });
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
  const fleet = page.getByTitle("Planned capital · Details");
  await expect(fleet).toHaveText("$2.10M");
  await page.getByLabel("Frequency").selectOption("30");
  await expect(fleet).toHaveText("$3.15M");
  await page.getByLabel("Frequency").selectOption("60");
  await button("Request council funding").click();
  await expect(page.getByText("Council approved")).toBeVisible();
  await expect(page.getByTitle("One-time purchases · Details")).toHaveText(
    "$1.05M",
  );
  await page.reload();
  await button(/Continue · Year 1/).click();
  await page.getByText("Airport Express · 60 min").click();
  await expect(page.getByText("Council approved")).toBeVisible();
  await expect(button("Request council funding")).toHaveCount(0);
  await button("Run weekday").click();
  await button("Skip day").click();
  await expect(page.getByTitle("Council grant · Details")).toHaveText("$1.05M");
  await button("Plan year 2").click();
  await expect(page.getByText("Airport Express · 60 min")).toBeVisible();
  await button("Create line").click();
  await pick("McMaster University");
  await pick("University of Waterloo");
  await button("Request council funding").click();
  await expect(page.getByText("Council declined")).toBeVisible();
  await expect(page.getByText(/You can fund the line yourself/)).toBeVisible();
  await button("Remove route").click();
  await expect(page.getByText(/Year 2 application used/)).toBeVisible();
  await expect(button("Run weekday")).toBeEnabled();
});
