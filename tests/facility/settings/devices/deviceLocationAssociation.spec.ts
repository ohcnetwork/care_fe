import { faker } from "@faker-js/faker";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { format } from "date-fns";
import {
  adminDisplayName,
  deviceInfoRow,
  deviceUrl,
  getDeviceViaApi,
} from "tests/helper/devices";
import { createDevice, createLocation } from "tests/helper/facilitySeed";
import { apiRequest } from "tests/helper/roleUser";
import { expectAndDismissToast, expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

test.use({ storageState: "tests/.auth/user.json" });

/**
 * Link a device to a location —
 * `flows/facility/device/link-device-to-location.mdx`. Each test seeds its
 * own device and locations through the API.
 */

const locationSheet = (page: Page) =>
  page.getByRole("dialog", { name: "Associate Location" });

const historyEntries = (sheet: Locator) => sheet.getByRole("listitem");

async function openLocationSheet(page: Page, button: "Associate" | "Change") {
  await deviceInfoRow(page, "Location")
    .getByRole("button", { name: button })
    .click();
  const sheet = locationSheet(page);
  await expect(sheet).toBeVisible();
  await expect(sheet.getByText("Location History")).toBeVisible();
  return sheet;
}

async function pickLocation(page: Page, sheet: Locator, name: string) {
  await sheet.getByRole("combobox", { name: "Select location" }).click();
  await page.getByPlaceholder("Search locations...").fill(name);
  await page.getByRole("option", { name, exact: true }).click();
  await expect(
    sheet.getByRole("combobox", { name: "Select location" }),
  ).toContainText(name);
}

/**
 * Checks the dates an entry shows against the saved placement at this
 * location: a placement can start and end on different days.
 */
async function expectPlacementDates(
  entry: Locator,
  facilityId: string,
  deviceId: string,
  locationId: string,
) {
  const { results } = await apiRequest<{
    results: { location: { id: string }; start: string; end: string | null }[];
  }>(`/api/v1/facility/${facilityId}/device/${deviceId}/location_history/`);
  const placement = results.find((item) => item.location.id === locationId);
  if (!placement) throw new Error(`No placement at location ${locationId}`);
  const dates = [placement.start, placement.end]
    .filter((date): date is string => !!date)
    .map((date) => format(new Date(date), "MMM d, yyyy"));
  for (const date of new Set(dates)) {
    await expect(entry.getByText(date, { exact: true })).toHaveCount(
      dates.filter((item) => item === date).length,
    );
  }
}

/** Closes the sheet with its own control: Escape can be taken by the picker. */
async function closeSheet(sheet: Locator) {
  await sheet.getByRole("button", { name: "Close" }).click();
  await expect(sheet).toBeHidden();
}

test.describe("Device Location Association", () => {
  let facilityId: string;
  let deviceId: string;
  let locationA: { id: string; name: string };
  let locationB: { id: string; name: string };

  test.beforeEach(async ({ page, request }) => {
    facilityId = getFacilityId();
    const suffix = faker.string.alphanumeric(6);
    [locationA, locationB] = await Promise.all([
      createLocation(request, facilityId, { name: `Device Room ${suffix}` }),
      createLocation(request, facilityId, {
        name: `Device Bed ${suffix}`,
        form: "bd",
      }),
    ]);
    const device = await createDevice(request, facilityId, {
      registeredName: `Located ${faker.string.alphanumeric(8)}`,
    });
    deviceId = device.id;
    await page.goto(deviceUrl(facilityId, deviceId));
    await expect(
      page.getByRole("heading", { name: device.registered_name, level: 1 }),
    ).toBeVisible();
  });

  test("a device with no location says so and has an empty history", async ({
    page,
  }) => {
    const row = deviceInfoRow(page, "Location");
    await expect(row).toContainText("No location associated");
    await expect(row.getByRole("link")).toHaveCount(0);

    const sheet = await openLocationSheet(page, "Associate");
    await expect(sheet.getByText("No locations found")).toBeVisible();
    await expect(historyEntries(sheet)).toHaveCount(0);
    await expect(
      sheet.getByRole("button", { name: "Associate", exact: true }),
    ).toBeDisabled();
  });

  test("associating a location links it on the row and opens a placement", async ({
    page,
  }) => {
    const linkedBy = await adminDisplayName();
    const sheet = await openLocationSheet(page, "Associate");
    await pickLocation(page, sheet, locationA.name);
    await sheet.getByRole("button", { name: "Associate", exact: true }).click();
    await expectToast(page, "Location associated successfully");

    await test.step("The sheet shows the current location and its placement", async () => {
      await expect(sheet.getByText("Current Location")).toBeVisible();
      await expect(
        sheet.getByRole("button", { name: "Disassociate" }),
      ).toBeVisible();
      const entries = historyEntries(sheet);
      await expect(entries).toHaveCount(1);
      await expect(entries.getByRole("link")).toHaveText(locationA.name);
      await expect(entries).toContainText("Room");
      await expect(entries).toContainText(`Associated by ${linkedBy}`);
      await expectPlacementDates(entries, facilityId, deviceId, locationA.id);
      await expect(entries.getByText("now", { exact: true })).toBeVisible();
    });

    await test.step("The Location row links to the location", async () => {
      await closeSheet(sheet);
      const row = deviceInfoRow(page, "Location");
      await expect(row).not.toContainText("No location associated");
      const link = row.getByRole("link");
      await expect(link).toHaveText(locationA.name);
      await expect(link).toHaveAttribute(
        "href",
        `/facility/${facilityId}/settings/locations/${locationA.id}`,
      );
      await expect(row.getByRole("button", { name: "Change" })).toBeVisible();

      await page.reload();
      await expect(
        deviceInfoRow(page, "Location").getByRole("link"),
      ).toHaveText(locationA.name);
    });
  });

  test("moving a device keeps a history of both placements", async ({
    page,
  }) => {
    await test.step("Link location A", async () => {
      const sheet = await openLocationSheet(page, "Associate");
      await pickLocation(page, sheet, locationA.name);
      await sheet
        .getByRole("button", { name: "Associate", exact: true })
        .click();
      await expectAndDismissToast(page, "Location associated successfully");
      await expect(sheet.getByText("Current Location")).toBeVisible();
      await closeSheet(sheet);
    });

    await test.step("Disassociate ends the placement at A", async () => {
      const sheet = await openLocationSheet(page, "Change");
      await expect(
        sheet.getByRole("link", { name: locationA.name }).first(),
      ).toBeVisible();
      await sheet.getByRole("button", { name: "Disassociate" }).click();
      await expectToast(page, "Location disassociated successfully");
      await expect(sheet.getByText("Current Location")).toBeHidden();
      await expect(
        sheet.getByRole("combobox", { name: "Select location" }),
      ).toBeVisible();

      const entry = historyEntries(sheet).filter({ hasText: locationA.name });
      await expect(entry).toHaveCount(1);
      await expect(entry.getByText("now", { exact: true })).toHaveCount(0);
      await expectPlacementDates(entry, facilityId, deviceId, locationA.id);
    });

    await test.step("Associate location B: B is open, A stays ended", async () => {
      const sheet = locationSheet(page);
      await pickLocation(page, sheet, locationB.name);
      await sheet
        .getByRole("button", { name: "Associate", exact: true })
        .click();
      await expectToast(page, "Location associated successfully");

      const entries = historyEntries(sheet);
      await expect(entries).toHaveCount(2);
      // The open placement is listed first.
      await expect(entries.first().getByRole("link")).toHaveText(
        locationB.name,
      );
      await expect(entries.first()).toContainText("Bed");
      await expect(
        entries.first().getByText("now", { exact: true }),
      ).toBeVisible();
      const entryA = entries.filter({ hasText: locationA.name });
      await expect(entryA.getByText("now", { exact: true })).toHaveCount(0);
      await expectPlacementDates(entryA, facilityId, deviceId, locationA.id);
      await closeSheet(sheet);
    });

    await test.step("The row and the saved device show location B", async () => {
      await page.reload();
      await expect(
        deviceInfoRow(page, "Location").getByRole("link"),
      ).toHaveText(locationB.name);
      expect(
        (await getDeviceViaApi(facilityId, deviceId)).current_location?.id,
      ).toBe(locationB.id);
    });
  });
});
