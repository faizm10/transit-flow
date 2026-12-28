import { test, expect } from "@playwright/test";

test("paused rail service refreshes vehicles and incidents at the same clock time", async ({
  page,
}) => {
  // Fix the service day so that this always loads the same weekday trains.
  await page.route("**/api/simulation?*", (route) => {
    const url = new URL(route.request().url());
    url.searchParams.set("date", "2027-01-06");
    return route.continue({ url: url.href });
  });
  await page.goto("/map?mode=simulate");
  await page.getByRole("button", { name: "Start simulation" }).click();
  await expect(
    page.getByRole("button", { name: "Play", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByLabel("Inspect vehicle").locator("option").first(),
  ).toHaveText(/· [1-9]\d* active/);
  const live = page.getByLabel("Live conditions");
  await live.check();
  const event = page.getByRole("button", {
    name: /(Snow|Rain|Highway traffic|Breakdown|Signal fault|Event crowd) at /,
  });
  await expect(event).toBeVisible();
  await live.uncheck();
  await expect(event).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Play", exact: true }),
  ).toBeVisible();
});
