import { expect, test } from "@playwright/test";

test("home page renders the main navigation", async ({ page }) => {
  await page.goto("/");
  // Assert structure, not marketing copy: the hero headline has been reworded
  // more than once ("Plan better transit" → "Design the GO network you wish
  // you had."), and each rewrite broke this test on main.
  await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();

  // Assert the link's destination, not its label. This test previously looked
  // for "Open Map"; the CTA was reworded to "Open TransitFlow" and the test
  // silently started failing on main. Where the button *goes* is the thing
  // that must not break.
  await expect(page.locator('a[href="/map"]').first()).toBeVisible();
});

test("homepage actions open the right map workflow", async ({ page }) => {
  await page.goto("/");
  const explore = page.getByRole("link", { name: "Explore GO routes", exact: true }).first();
  const design = page.getByRole("link", { name: "Design a route", exact: true }).first();
  await expect(explore).toHaveAttribute("href", "/map?entry=network&mode=browse");
  await explore.click();
  await expect(page.getByRole("searchbox", { name: "Search routes or stations" })).toBeVisible();
  await page.goto("/");
  await design.click();
  await expect(page.getByRole("heading", { name: "Design a route" })).toBeVisible();
  await expect(page.getByRole("tab", { name: "Create" })).toHaveAttribute("aria-selected", "true");
});

test("workspace shell renders", async ({ page }) => {
  await page.goto("/datasets");

  // Signed out, the workspace is browsable and prompts for sign-in. This
  // guards a real regression: the shell is a Server Component and the nav is a
  // Client Component, and passing icon components across that boundary made
  // every request 500 while the build still passed.
  await expect(page.getByRole("heading", { name: "Datasets", level: 1 })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Workspace" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Map" })).toHaveAttribute(
    "href",
    "/map"
  );
});

test("the report dialog keeps its accessible name and focus in dark mode", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("theme", "dark"));
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");

  const report = page.getByRole("button", { name: "Report a bug" }).first();
  await report.click();
  const dialog = page.getByRole("dialog", { name: "Report a bug" });
  await expect(dialog.getByRole("textbox", { name: "What went wrong?" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(report).toBeFocused();
});
