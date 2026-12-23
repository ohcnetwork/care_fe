import { faker } from "@faker-js/faker";
import { expect, test } from "@playwright/test";
import { createFacility } from "tests/helper/facilitySeed";
import { getApiHeaders, getApiUrl } from "tests/helper/utils";

test.use({ storageState: "tests/.auth/user.json" });

test("opens Inventory and Pharmacy only when the location uses inventory", async ({
  page,
  request,
}) => {
  // A facility of its own, so the location never shows in the shared
  // facility's location lists.
  const facilityId = (await createFacility(request)).id;
  const locationUrl = `${getApiUrl()}/api/v1/facility/${facilityId}/location/`;
  const headers = getApiHeaders();
  const location = {
    name: `Inventory ${faker.string.alphanumeric(8)}`,
    description: "",
    status: "active",
    operational_status: "O",
    form: "ro",
    mode: "kind",
    organizations: [],
    inventory_usage: "none",
  };
  const created = await page.request.post(locationUrl, {
    headers,
    data: location,
  });
  await expect(created).toBeOK();
  const { id } = await created.json();
  const basePath = `/facility/${facilityId}/locations/${id}`;
  const heading = (name: string) =>
    page.getByRole("heading", { name, exact: true });
  const overview = new RegExp(`${basePath}/overview$`);
  const toaster = page.locator(".toaster.group");
  const unavailable = toaster.getByText(
    "Inventory and pharmacy aren't available here",
  );
  const quickLinks = page.getByRole("region", { name: "Quick links" });

  await test.step("Sends Inventory and Pharmacy to the overview when usage is None", async () => {
    for (const path of [
      "/inventory/summary",
      "/inventory/internal/dispatch",
      "/inventory/internal/receive/orders/new",
      "/inventory/internal/receive/deliveries/new",
      "/medication_requests",
      "/medication_dispense",
      "/medication_return",
    ]) {
      await page.goto(basePath + path);
      await expect(page, path).toHaveURL(overview);
      await expect(unavailable, path).toBeVisible();
    }
    await expect(quickLinks).toBeVisible();
    await expect(heading("Pharmacy")).toHaveCount(0);
    await expect(
      quickLinks.getByRole("link", { name: "Items", exact: true }),
    ).toHaveCount(0);
  });

  await test.step("Keeps To Receive open when usage is None", async () => {
    await quickLinks
      .getByRole("link", { name: "To Receive", exact: true })
      .click();
    await expect(heading("To Receive")).toBeVisible();
    await expect(unavailable).toHaveCount(0);
    await expect(
      page.getByRole("link", { name: "Raise Stock Request" }),
    ).toHaveCount(0);
  });

  await test.step("Opens Inventory but not External Supply for Consumption", async () => {
    const updated = await page.request.put(`${locationUrl}${id}/`, {
      headers,
      data: { ...location, inventory_usage: "consumption" },
    });
    await expect(updated).toBeOK();

    await page.goto(`${basePath}/inventory/internal/dispatch`);
    await expect(heading("To Dispatch")).toBeVisible();
    await expect(unavailable).toHaveCount(0);

    await page.goto(`${basePath}/inventory/external/orders/outgoing`);
    await expect(page).toHaveURL(overview);
    await expect(
      toaster.getByText("External supply isn't available here"),
    ).toBeVisible();
  });
});
