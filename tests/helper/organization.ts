import type { Page } from "@playwright/test";

/**
 * Opens the fixture state from the home page's Governance tab. Its card is
 * matched by name: the type label under it ("Government", "State") depends on
 * the organization's metadata, which differs between fixture versions.
 */
export async function openFixtureGovernmentOrganization(page: Page) {
  await page.goto("/");
  await page.getByRole("tab", { name: "Governance" }).click();
  await page
    .getByRole("link", { name: /\bKerala\b/ })
    .first()
    .click();
  await page.waitForURL(/\/organization\/[^/?]+/);
}
