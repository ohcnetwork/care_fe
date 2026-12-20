import { faker } from "@faker-js/faker";
import { expect, test, type Page } from "@playwright/test";
import { departmentCards } from "tests/helper/departmentSelect";
import {
  deviceInfoRow,
  devicesUrl,
  deviceUrl,
  getDeviceViaApi,
} from "tests/helper/devices";
import { createDevice, createLocation } from "tests/helper/facilitySeed";
import { createRoleUser, newSignedInPage } from "tests/helper/roleUser";
import { expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

/**
 * Device permissions against the real backend. The fixture Nurse and Staff
 * hold their roles in the facility's Administration department, so they see
 * devices with no managing department. "Can Manage Devices on Facility" is
 * held by Staff but not by Nurse; neither holds "Can Manage Facility
 * Organizations". Care shows every control to both; the backend refuses.
 */

const uniqueName = (label: string) =>
  `${label} ${faker.string.alphanumeric(8)}`;

async function searchDevices(page: Page, facilityId: string, text: string) {
  await page.goto(devicesUrl(facilityId));
  await page.getByRole("textbox", { name: "Search devices..." }).fill(text);
}

async function registerDevice(page: Page, facilityId: string, name: string) {
  await page.goto(devicesUrl(facilityId));
  await page.getByRole("link", { name: "Add Device" }).click();
  await page.getByRole("textbox", { name: "Registered Name *" }).fill(name);
  await page.getByRole("button", { name: "Save" }).click();
}

test.describe("Device permissions as Nurse", () => {
  test.use({ storageState: "tests/.auth/nurse.json" });

  let facilityId: string;

  test.beforeEach(() => {
    facilityId = getFacilityId();
  });

  test("a nurse sees Add Device but cannot register a device", async ({
    page,
  }) => {
    const name = uniqueName("Nurse device");
    await registerDevice(page, facilityId, name);
    await expectToast(page, "You do not have permission to create device");
    // The form stays open with the typed name.
    await expect(page).toHaveURL(/\/settings\/devices\/create$/);
    await expect(
      page.getByRole("textbox", { name: "Registered Name *" }),
    ).toHaveValue(name);

    await searchDevices(page, facilityId, name);
    await expect(
      page.getByText("No devices match your search criteria"),
    ).toBeVisible();
  });

  test("a nurse cannot edit or delete a device", async ({ page, request }) => {
    const device = await createDevice(request, facilityId, {
      registeredName: uniqueName("Nurse edit"),
    });

    await test.step("The edit is refused", async () => {
      await page.goto(`${deviceUrl(facilityId, device.id)}/edit`);
      const registeredName = page.getByRole("textbox", {
        name: "Registered Name *",
      });
      await expect(registeredName).toHaveValue(device.registered_name);
      await registeredName.fill(uniqueName("Renamed"));
      await page.getByRole("button", { name: "Save" }).click();
      await expectToast(page, "You do not have permission to update device");
      await expect(page).toHaveURL(/\/edit$/);
    });

    await test.step("The delete is refused", async () => {
      await page.goto(deviceUrl(facilityId, device.id));
      await expect(
        page.getByRole("heading", { name: device.registered_name, level: 1 }),
      ).toBeVisible();
      await page.getByRole("button", { name: "Delete" }).click();
      await page
        .getByRole("alertdialog", { name: "Delete Device" })
        .getByRole("button", { name: /^Delete/ })
        .click();
      await expectToast(page, "You do not have permission to update device");
    });

    await test.step("The device is unchanged", async () => {
      await page.reload();
      await expect(
        page.getByRole("heading", { name: device.registered_name, level: 1 }),
      ).toBeVisible();
      expect(
        (await getDeviceViaApi(facilityId, device.id)).registered_name,
      ).toBe(device.registered_name);
    });
  });

  test("a nurse cannot link a device to a location", async ({
    page,
    request,
  }) => {
    const [location, device] = await Promise.all([
      createLocation(request, facilityId, { name: uniqueName("Nurse room") }),
      createDevice(request, facilityId, {
        registeredName: uniqueName("Nurse location"),
      }),
    ]);
    await page.goto(deviceUrl(facilityId, device.id));
    await deviceInfoRow(page, "Location")
      .getByRole("button", { name: "Associate" })
      .click();
    const sheet = page.getByRole("dialog", { name: "Associate Location" });
    await sheet.getByRole("combobox", { name: "Select location" }).click();
    await page.getByPlaceholder("Search locations...").fill(location.name);
    await page
      .getByRole("option", { name: location.name, exact: true })
      .click();
    await sheet.getByRole("button", { name: "Associate", exact: true }).click();
    await expectToast(page, "You do not have permission to update device");
    await expect(sheet.getByText("Current Location")).toHaveCount(0);

    await page.reload();
    await expect(deviceInfoRow(page, "Location")).toContainText(
      "No location associated",
    );
    expect(
      (await getDeviceViaApi(facilityId, device.id)).current_location,
    ).toBeNull();
  });

  test("a nurse cannot add a service record", async ({ page, request }) => {
    const device = await createDevice(request, facilityId, {
      registeredName: uniqueName("Nurse service"),
    });
    await page.goto(deviceUrl(facilityId, device.id));
    await expect(page.getByText("No service history available")).toBeVisible();

    await page.getByRole("button", { name: "Add Service Record" }).click();
    const sheet = page.getByRole("dialog", { name: "Add Service Record" });
    await sheet
      .getByRole("textbox", { name: "Notes *" })
      .fill(faker.lorem.sentence());
    await sheet.getByRole("button", { name: "Save" }).click();
    await expectToast(page, "You do not have permission to access the device");
    await expect(sheet).toBeVisible();

    await page.reload();
    await expect(page.getByText("No service history available")).toBeVisible();
  });
});

test.describe("Device permissions as Staff", () => {
  test.use({ storageState: "tests/.auth/staff.json" });

  let facilityId: string;

  test.beforeEach(() => {
    facilityId = getFacilityId();
  });

  test("staff can register a device", async ({ page }) => {
    const name = uniqueName("Staff device");
    await registerDevice(page, facilityId, name);
    await expectToast(page, "Device registered successfully");

    await searchDevices(page, facilityId, name);
    await page.getByRole("link", { name }).click();
    await expect(page.getByRole("heading", { name, level: 1 })).toBeVisible();
  });

  test("staff cannot change the managing department", async ({
    browser,
    request,
  }) => {
    // A Staff user of Administration only (the fixture Staff may hold its
    // role in more departments).
    const staff = await createRoleUser({ role: "Staff", facilityId });
    const device = await createDevice(request, facilityId, {
      registeredName: uniqueName("Staff department"),
    });
    const { context, page } = await newSignedInPage(browser, staff);
    try {
      await page.goto(deviceUrl(facilityId, device.id));
      await deviceInfoRow(page, "Managing Organization")
        .getByRole("button", { name: "Associate" })
        .click();
      const sheet = page.getByRole("dialog", { name: "Manage Organization" });
      await expect(sheet).toBeVisible();
      // Staff's only department, Administration, is preselected.
      await expect(departmentCards(sheet)).toContainText("Administration");
      await sheet.getByRole("button", { name: "Add Organization" }).click();
      await expectToast(
        page,
        "You do not have permission to manage facility organization",
      );
      await expect(sheet).toBeVisible();

      await page.reload();
      await expect(deviceInfoRow(page, "Managing Organization")).toContainText(
        "No organization associated",
      );
    } finally {
      await context.close();
    }
    expect(
      (await getDeviceViaApi(facilityId, device.id)).managing_organization,
    ).toBeNull();
  });
});
