import { faker } from "@faker-js/faker";
import { expect, test, type Page } from "@playwright/test";
import {
  deviceInfoRow,
  devicesUrl,
  deviceUrl,
  technicalDetail,
} from "tests/helper/devices";
import { createDevice } from "tests/helper/facilitySeed";
import { apiRequest } from "tests/helper/roleUser";
import { getFacilityId } from "tests/support/facilityId";

test.use({ storageState: "tests/.auth/user.json" });

/**
 * View devices — `flows/facility/device/view-devices.mdx`: the device list
 * (search, count, empty states) and the device page (Technical Details,
 * Contact Information, encounter history, load error).
 */

const TECHNICAL_DETAILS = [
  "Identifier",
  "Manufacturer",
  "Model Number",
  "Serial Number",
  "Lot Number",
  "Part Number",
  "Manufacture Date",
  "Expiration Date",
];

const contactCard = (page: Page) =>
  page.locator('[data-slot="card"]').filter({
    has: page.getByRole("heading", { name: "Contact Information" }),
  });

/** A contact of the Contact Information card: its value, by its type label. */
const contactValue = (page: Page, label: string) =>
  contactCard(page)
    .locator("dt", { hasText: new RegExp(`^${label}$`) })
    .locator("xpath=following-sibling::dd[1]");

const searchBox = (page: Page) => page.getByPlaceholder("Search devices...");

test.describe("View devices", () => {
  let facilityId: string;

  test.beforeEach(() => {
    facilityId = getFacilityId();
  });

  test("a bare device shows dashes, no contact card and no encounter history", async ({
    page,
    request,
  }) => {
    const device = await createDevice(request, facilityId, {
      registeredName: `Bare ${faker.string.alphanumeric(8)}`,
    });
    await page.goto(deviceUrl(facilityId, device.id));
    await expect(
      page.getByRole("heading", { name: device.registered_name, level: 1 }),
    ).toBeVisible();

    await test.step("Every technical detail reads '-'", async () => {
      await expect(
        page.getByRole("heading", { name: "Technical Details" }),
      ).toBeVisible();
      for (const label of TECHNICAL_DETAILS) {
        await expect(technicalDetail(page, label), label).toHaveText("-");
      }
    });

    await test.step("There is no Contact Information card", async () => {
      await expect(
        page.getByRole("heading", { name: "Device Information" }),
      ).toBeVisible();
      await expect(
        page.getByRole("heading", { name: "Contact Information" }),
      ).toHaveCount(0);
    });

    await test.step("View History shows no encounters", async () => {
      await deviceInfoRow(page, "Encounter")
        .getByRole("button", { name: "View History" })
        .click();
      const history = page.getByRole("dialog", {
        name: "Device Encounter History",
      });
      await expect(history).toBeVisible();
      await expect(history.getByText("No encounters found")).toBeVisible();
      await expect(history.getByRole("listitem")).toHaveCount(0);
    });
  });

  test("shows technical details and contact links with the right scheme", async ({
    page,
  }) => {
    const phone = `+91${faker.helpers.fromRegExp(/[6-9][0-9]{9}/)}`;
    const sms = `+91${faker.helpers.fromRegExp(/[6-9][0-9]{9}/)}`;
    const fax = `+91${faker.helpers.fromRegExp(/[6-9][0-9]{9}/)}`;
    const email = `device-${faker.string.alphanumeric(6).toLowerCase()}@example.test`;
    const url = `https://example.test/device/${faker.string.alphanumeric(6)}`;
    const pager = faker.string.numeric(6);
    const other = `Extension ${faker.string.numeric(4)}`;
    const details = {
      identifier: faker.string.alphanumeric(10),
      manufacturer: faker.company.name(),
      model_number: faker.string.alphanumeric(6),
      serial_number: faker.string.alphanumeric(12),
      lot_number: faker.string.alphanumeric(8),
      part_number: faker.string.alphanumeric(8),
    };
    const device = await apiRequest<{ id: string; registered_name: string }>(
      `/api/v1/facility/${facilityId}/device/`,
      {
        body: {
          registered_name: `Contacts ${faker.string.alphanumeric(8)}`,
          status: "active",
          availability_status: "available",
          ...details,
          manufacture_date: "2024-03-10T12:00:00Z",
          expiration_date: "2030-11-25T12:00:00Z",
          contact: [
            { system: "phone", value: phone, use: "work" },
            { system: "email", value: email, use: "work" },
            { system: "url", value: url, use: "work" },
            { system: "sms", value: sms, use: "work" },
            { system: "fax", value: fax, use: "work" },
            { system: "pager", value: pager, use: "work" },
            { system: "other", value: other, use: "work" },
          ],
        },
      },
    );
    await page.goto(deviceUrl(facilityId, device.id));
    await expect(
      page.getByRole("heading", { name: device.registered_name, level: 1 }),
    ).toBeVisible();

    await test.step("Technical Details shows each value", async () => {
      await expect(technicalDetail(page, "Identifier")).toHaveText(
        details.identifier,
      );
      await expect(technicalDetail(page, "Manufacturer")).toHaveText(
        details.manufacturer,
      );
      await expect(technicalDetail(page, "Model Number")).toHaveText(
        details.model_number,
      );
      await expect(technicalDetail(page, "Serial Number")).toHaveText(
        details.serial_number,
      );
      await expect(technicalDetail(page, "Lot Number")).toHaveText(
        details.lot_number,
      );
      await expect(technicalDetail(page, "Part Number")).toHaveText(
        details.part_number,
      );
      await expect(technicalDetail(page, "Manufacture Date")).toHaveText(
        "10/03/2024",
      );
      await expect(technicalDetail(page, "Expiration Date")).toHaveText(
        "25/11/2030",
      );
    });

    await test.step("Contact links open with the right scheme", async () => {
      await expect(
        contactCard(page).getByText(
          "Contact points associated with this device",
        ),
      ).toBeVisible();
      await expect(
        contactValue(page, "Phone").getByRole("link", { name: phone }),
      ).toHaveAttribute("href", `tel:${phone}`);
      await expect(
        contactValue(page, "Email").getByRole("link", { name: email }),
      ).toHaveAttribute("href", `mailto:${email}`);
      const urlLink = contactValue(page, "URL").getByRole("link", {
        name: url,
      });
      await expect(urlLink).toHaveAttribute("href", url);
      await expect(urlLink).toHaveAttribute("target", "_blank");
      await expect(urlLink).toHaveAttribute("rel", "noopener noreferrer");
      await expect(
        contactCard(page).getByRole("link", { name: sms }),
      ).toHaveAttribute("href", `sms:${sms}`);
      await expect(
        contactCard(page).getByRole("link", { name: fax }),
      ).toHaveAttribute("href", `tel:${fax}`);
      // Pager and Other values are plain text, not links.
      await expect(contactValue(page, "Other")).toHaveText(other);
      await expect(contactValue(page, "Other").getByRole("link")).toHaveCount(
        0,
      );
      await expect(
        contactCard(page).getByText(pager, { exact: true }),
      ).toBeVisible();
      await expect(
        contactCard(page).getByRole("link", { name: pager }),
      ).toHaveCount(0);
    });
  });

  test.fixme("labels SMS, Fax and Pager contacts with their type names", async ({
    page,
  }) => {
    // Expected "SMS", "Fax" and "Pager"; the card shows the raw keys "sms",
    // "fax" and "pager": DeviceShow renders `t(contact.system)`
    // (src/pages/Facility/settings/devices/DeviceShow.tsx:152), and en.json
    // has no such keys (the form uses `contact_system_*`).
    const device = await apiRequest<{ id: string }>(
      `/api/v1/facility/${facilityId}/device/`,
      {
        body: {
          registered_name: `Labels ${faker.string.alphanumeric(8)}`,
          status: "active",
          availability_status: "available",
          contact: [
            { system: "sms", value: "+919876543210", use: "work" },
            { system: "fax", value: "+919876543211", use: "work" },
            { system: "pager", value: "123456", use: "work" },
          ],
        },
      },
    );
    await page.goto(deviceUrl(facilityId, device.id));
    await expect(contactCard(page).locator("dt")).toHaveText([
      "SMS",
      "Fax",
      "Pager",
    ]);
  });

  test("a failed device load can be retried", async ({ page, request }) => {
    const device = await createDevice(request, facilityId, {
      registeredName: `Retry ${faker.string.alphanumeric(8)}`,
    });
    await page.route(
      (url) => url.pathname.endsWith(`/device/${device.id}/`),
      (route) =>
        route.request().method() === "GET"
          ? route.fulfill({ status: 500, json: { detail: "Server error" } })
          : route.fallback(),
      { times: 1 },
    );
    await page.goto(deviceUrl(facilityId, device.id));

    await expect(
      page.getByText("Unable to load this device. Please try again."),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Device", exact: true, level: 1 }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Device Information" }),
    ).toHaveCount(0);

    await page.getByRole("button", { name: "Try Again" }).click();
    await expect(
      page.getByRole("heading", { name: device.registered_name, level: 1 }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Device Information" }),
    ).toBeVisible();
    await expect(
      page.getByText("Unable to load this device. Please try again."),
    ).toHaveCount(0);
  });

  test("searches by name or user friendly name and counts the matches", async ({
    page,
    request,
  }) => {
    const token = faker.string.alphanumeric(10);
    const device = await createDevice(request, facilityId, {
      registeredName: `Monitor ${token}`,
      userFriendlyName: `Bedside ${token} friendly`,
      status: "inactive",
      availabilityStatus: "damaged",
    });
    await page.goto(devicesUrl(facilityId));
    await expect(page.getByRole("heading", { name: "Devices" })).toBeVisible();

    await test.step("Search by the user friendly name", async () => {
      await searchBox(page).fill(`Bedside ${token}`);
      const card = page.getByRole("link", {
        name: new RegExp(device.registered_name),
      });
      await expect(card).toHaveCount(1);
      await expect(card).toContainText(`Bedside ${token} friendly`);
      await expect(card).toContainText("Inactive");
      await expect(card).toContainText("Damaged");
      await expect(page.getByText("1 Device", { exact: true })).toBeVisible();
      await expect(card).toHaveAttribute(
        "href",
        deviceUrl(facilityId, device.id),
      );
    });

    await test.step("A search with no match shows the filtered empty state", async () => {
      await searchBox(page).fill(`No such device ${token}`);
      await expect(
        page.getByText("No devices match your search criteria"),
      ).toBeVisible();
      await expect(page.getByText("0 Devices", { exact: true })).toBeVisible();
    });
  });

  test("an empty device list says no devices are available", async ({
    page,
  }) => {
    await page.route(
      (url) => url.pathname.endsWith(`/facility/${facilityId}/device/`),
      (route) =>
        route.request().method() === "GET"
          ? route.fulfill({ json: { count: 0, results: [] } })
          : route.fallback(),
    );
    await page.goto(devicesUrl(facilityId));
    await expect(page.getByText("No devices available")).toBeVisible();
    await expect(page.getByText("0 Devices", { exact: true })).toBeVisible();
    await expect(
      page.getByText("No devices match your search criteria"),
    ).toHaveCount(0);
  });
});
