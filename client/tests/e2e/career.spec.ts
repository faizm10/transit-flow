import { expect, test } from "@playwright/test";

test("a tile-free career reaches year two and resumes separately from sandbox routes", async ({
  page,
}) => {
  await page.route("**/*mapbox*/*", (r) => r.abort());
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
  await expect(page.locator("details[open] summary")).toBeFocused();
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
