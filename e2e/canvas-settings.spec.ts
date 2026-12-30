import { test, expect } from "@playwright/test";

test.describe("Settings → Canvas", () => {
  test("shows behavior toggles and a rebindable keybind list", async ({ page }) => {
    await page.goto("/settings");
    await page.getByRole("button", { name: "Canvas" }).click();

    await expect(page.getByText("Go back to Move after using a tool")).toBeVisible();
    await expect(page.getByText("Arrow keys move the view")).toBeVisible();
    await expect(page.getByText("How far, in pixels")).toBeVisible();
    await expect(page.locator("li", { hasText: "Lasso" })).toBeVisible();
    await expect(page.getByText("V", { exact: true })).toBeVisible();
  });

  test("rebinding a Canvas tool shortcut updates its displayed keys", async ({ page }) => {
    await page.goto("/settings");
    await page.getByRole("button", { name: "Canvas" }).click();

    const row = page.locator("li", { hasText: "Lasso" });
    await row.getByRole("button", { name: "Change" }).click();
    await page.keyboard.press("KeyQ");

    await expect(row.getByText("Q", { exact: true })).toBeVisible();
  });
});
