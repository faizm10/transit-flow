import { expect, test } from "@playwright/test";

test("a tile-free career reaches year two and resumes separately from sandbox routes", async ({
  page,
}) => {
  await page.route("**/*mapbox*/*", (r) => r.abort());
  await page.goto("/play");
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
