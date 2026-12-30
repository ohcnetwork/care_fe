import { createFacility } from "tests/helper/facilitySeed";
import { getFacilityId } from "tests/support/facilityId";
import { expect, test } from "tests/test";

test.use({ storageState: "tests/.auth/user.json" });

const SERVICE_NAME = "Main Pharmacy";

test("doesn't show the previous facility's services after switching facility", async ({
  page,
  request,
}) => {
  const other = await createFacility(request);

  await page.goto(`/facility/${getFacilityId()}/services`);
  const service = page.getByRole("link", { name: SERVICE_NAME });
  await expect(service).toBeVisible();

  // Hold the other facility's list back, so only cached data can be on screen.
  let release = () => {};
  const released = new Promise<void>((resolve) => (release = resolve));
  await page.route(
    `**/api/v1/facility/${other.id}/healthcare_service/**`,
    async (route) => {
      await released;
      await route.continue();
    },
  );

  // Switch inside the app: a page load would empty the query cache.
  await page.getByRole("link", { name: "View Dashboard", exact: true }).click();
  await page
    .getByRole("tabpanel", { name: "Facilities" })
    .getByRole("link", { name: `${other.name} View facility details` })
    .click();
  await expect(page).toHaveURL(new RegExp(`/facility/${other.id}/overview$`));
  await page
    .locator('[data-sidebar="sidebar"]')
    .getByRole("link", { name: "Services", exact: true })
    .click();
  await expect(page).toHaveURL(new RegExp(`/facility/${other.id}/services`));
  await expect(page.getByRole("heading", { name: "Services" })).toBeVisible();
  await expect(service).toBeHidden();

  release();
  await expect(page.getByText("No services found")).toBeVisible();
  await expect(service).toBeHidden();
});
