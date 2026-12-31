// =============================================================================
// FULCRUM-INDIA 3.0 — Playwright Browser, Scroll, Sidebar, Responsive & A11y E2E
// =============================================================================

import { test, expect } from "@playwright/test";

test.describe("FULCRUM 3.0 P0 Scroll, Responsive, Theme & Security Browser Suite", () => {
  test("P0-A: mouse-wheel scrolling works smoothly on long pages with zero overflow trap", async ({ page }) => {
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.goto("/", { waitUntil: "networkidle" });

    // Confirm root CSS does NOT trap wheel scrolling
    const styles = await page.evaluate(() => {
      const hs = getComputedStyle(document.documentElement);
      const bs = getComputedStyle(document.body);
      return {
        htmlOverflowX: hs.overflowX,
        bodyOverflowX: bs.overflowX,
        bodyOverscrollY: bs.overscrollBehaviorY,
      };
    });
    expect(styles.htmlOverflowX).toBe("clip");
    expect(styles.bodyOverflowX).not.toBe("hidden");
    expect(styles.bodyOverscrollY).not.toBe("none");

    // Top -> Middle via real mouse wheel
    const y0 = await page.evaluate(() => window.scrollY);
    await page.mouse.move(680, 400);
    await page.mouse.wheel(0, 700);
    await page.waitForTimeout(450);
    const y1 = await page.evaluate(() => window.scrollY);
    expect(y1).toBeGreaterThan(y0 + 100);

    // Middle -> Further Down via real mouse wheel
    await page.mouse.wheel(0, 900);
    await page.waitForTimeout(450);
    const y2 = await page.evaluate(() => window.scrollY);
    expect(y2).toBeGreaterThan(y1 + 100);
  });

  test("renders Landing, Privacy, Terms, Login & Signup with zero horizontal overflow across mobile/tablet/desktop", async ({
    page,
  }) => {
    const viewports = [
      { width: 320, height: 568 },
      { width: 390, height: 844 },
      { width: 768, height: 1024 },
      { width: 1366, height: 768 },
    ];
    for (const vp of viewports) {
      await page.setViewportSize(vp);
      for (const route of ["/", "/login", "/signup", "/privacy", "/terms"]) {
        await page.goto(route, { waitUntil: "domcontentloaded" });
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth > document.documentElement.clientWidth
        );
        expect(overflow, `Horizontal overflow at ${vp.width}x${vp.height} on ${route}`).toBe(false);
      }
    }
  });

  test("renders Light/Dark theme toggle cleanly on landing and login", async ({ page }) => {
    await page.goto("/login");
    await expect(page.getByRole("heading", { name: /sign in to fulcrum-india/i })).toBeVisible();
    await page.getByRole("button", { name: /toggle light\/dark theme/i }).click();
    const isDark = await page.evaluate(() => document.documentElement.classList.contains("dark"));
    expect(isDark).toBe(true);
  });

  test("navigates to public Aspirant registration and validates form semantics", async ({ page }) => {
    await page.goto("/login");
    await page.getByRole("link", { name: /register as aspirant/i }).click();
    await expect(page).toHaveURL(/\/signup/);
    await expect(page.getByRole("heading", { name: /register your venture/i })).toBeVisible();
    await expect(page.getByLabel(/founder full name/i)).toBeVisible();
    await expect(page.getByLabel(/district/i)).toBeVisible();
  });

  test("redirects unauthenticated visitors on protected routes back to /login", async ({ page }) => {
    for (const route of ["/dashboard", "/consultations", "/guide", "/sme", "/admin", "/admin/accounts"]) {
      await page.goto(route);
      await expect(page).toHaveURL(/\/login/);
    }
  });
});
