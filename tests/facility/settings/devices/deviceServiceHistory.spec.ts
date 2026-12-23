import { faker } from "@faker-js/faker";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { format } from "date-fns";
import { deviceUrl, pickCalendarDate } from "tests/helper/devices";
import { getFieldErrorMessage } from "tests/helper/error";
import { createDevice } from "tests/helper/facilitySeed";
import { expectAndDismissToast, expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

test.use({ storageState: "tests/.auth/user.json" });

/**
 * Record a device's service history —
 * `flows/facility/device/record-device-service-history.mdx`. Every test
 * works on its own device, created through the API.
 */

const serviceCard = (page: Page) =>
  page
    .locator('[data-slot="card"]')
    .filter({ has: page.getByRole("heading", { name: "Service History" }) });

/** The table's body rows (the header row has column headers, not cells). */
const serviceRows = (page: Page) =>
  page
    .getByRole("table", { name: "Service History" })
    .getByRole("row")
    .filter({ has: page.getByRole("cell") });

const serviceDateTrigger = (sheet: Locator) =>
  sheet
    .locator('[data-slot="form-item"]')
    .filter({ hasText: "Service Date" })
    .locator('[data-slot="popover-trigger"]');

const notesField = (sheet: Locator) =>
  sheet.getByRole("textbox", { name: "Notes *" });

async function openAddSheet(page: Page) {
  await serviceCard(page)
    .getByRole("button", { name: "Add Service Record" })
    .click();
  const sheet = page.getByRole("dialog", { name: "Add Service Record" });
  await expect(sheet).toBeVisible();
  return sheet;
}

async function addRecord(page: Page, note: string, date?: Date) {
  const sheet = await openAddSheet(page);
  if (date) await pickCalendarDate(page, serviceDateTrigger(sheet), date);
  await notesField(sheet).fill(note);
  await sheet.getByRole("button", { name: "Save" }).click();
  await expectAndDismissToast(page, "Service record added successfully");
  await expect(sheet).toBeHidden();
}

test.describe("Device service history", () => {
  let facilityId: string;
  let deviceId: string;

  test.beforeEach(async ({ page, request }) => {
    facilityId = getFacilityId();
    const device = await createDevice(request, facilityId, {
      registeredName: `Service ${faker.string.alphanumeric(8)}`,
    });
    deviceId = device.id;
    await page.goto(deviceUrl(facilityId, deviceId));
    await expect(
      page.getByRole("heading", { name: device.registered_name, level: 1 }),
    ).toBeVisible();
  });

  test("adds and edits records, newest service date first", async ({
    page,
  }) => {
    const today = new Date();
    const pastDate = new Date(today.getFullYear() - 1, 5, 15);
    const olderNote = `Calibrated ${faker.string.alphanumeric(6)}`;
    const newerNote = `Filter replaced ${faker.string.alphanumeric(6)}`;
    const editedNote = `Recalibrated ${faker.string.alphanumeric(6)}`;

    await test.step("A device starts with no service history", async () => {
      await expect(
        serviceCard(page).getByText("No service history available"),
      ).toBeVisible();
      await expect(serviceRows(page)).toHaveCount(0);
    });

    await test.step("Save stays disabled until a note is typed", async () => {
      const sheet = await openAddSheet(page);
      await expect(serviceDateTrigger(sheet)).toContainText(
        format(today, "PPP"),
      );
      await expect(sheet.getByRole("button", { name: "Save" })).toBeDisabled();
      await page.keyboard.press("Escape");
      await expect(sheet).toBeHidden();
    });

    await test.step("Add an older and a newer record", async () => {
      await addRecord(page, olderNote, pastDate);
      await expect(serviceRows(page)).toHaveCount(1);
      await addRecord(page, newerNote);
      await expect(serviceRows(page)).toHaveCount(2);
    });

    await test.step("The newest service date is listed first", async () => {
      await expect(serviceRows(page).nth(0)).toContainText(
        format(today, "PPP"),
      );
      await expect(serviceRows(page).nth(0)).toContainText(newerNote);
      await expect(serviceRows(page).nth(1)).toContainText(
        format(pastDate, "PPP"),
      );
      await expect(serviceRows(page).nth(1)).toContainText(olderNote);
    });

    await test.step("Edit the older record", async () => {
      await serviceRows(page)
        .filter({ hasText: olderNote })
        .getByRole("button", { name: "Edit Service Record" })
        .click();
      const sheet = page.getByRole("dialog", { name: "Edit Service Record" });
      await expect(sheet).toBeVisible();
      await expect(notesField(sheet)).toHaveValue(olderNote);
      await expect(serviceDateTrigger(sheet)).toContainText(
        format(pastDate, "PPP"),
      );

      const update = sheet.getByRole("button", { name: "Update" });
      await expect(update).toBeDisabled();
      await notesField(sheet).fill(editedNote);
      await expect(update).toBeEnabled();
      await notesField(sheet).fill(olderNote);
      await expect(update).toBeDisabled();
      await notesField(sheet).fill(editedNote);
      await update.click();
      await expectToast(page, "Service record updated successfully");
      await expect(sheet).toBeHidden();
    });

    await test.step("The edit persists after a reload", async () => {
      await page.reload();
      await expect(serviceRows(page)).toHaveCount(2);
      await expect(serviceRows(page).nth(0)).toContainText(newerNote);
      await expect(serviceRows(page).nth(1)).toContainText(editedNote);
      await expect(serviceRows(page).nth(1)).toContainText(
        format(pastDate, "PPP"),
      );
      await expect(serviceCard(page).getByText(olderNote)).toHaveCount(0);
    });
  });

  test("a long note shows Read more and expands", async ({ page }) => {
    const shortNote = `Checked ${faker.string.alphanumeric(6)}`;
    const longNote = `Long service ${faker.string.alphanumeric(6)} ${faker.lorem.sentences(12)}`;
    await addRecord(page, shortNote);
    await addRecord(page, longNote);

    await expect(
      serviceRows(page)
        .filter({ hasText: shortNote })
        .getByRole("button", { name: "Read more" }),
    ).toBeHidden();

    const longRow = serviceRows(page).filter({ hasText: longNote });
    const readMore = longRow.getByRole("button", { name: "Read more" });
    await expect(readMore).toBeVisible();
    const note = longRow.getByText(longNote);
    const collapsed = (await note.boundingBox())?.height ?? 0;
    await readMore.click();
    await expect(readMore).toHaveCount(0);
    await expect
      .poll(async () => (await note.boundingBox())?.height ?? 0)
      .toBeGreaterThan(collapsed * 2);
  });

  test("rejects a blank note and a future service date", async ({ page }) => {
    const sheet = await openAddSheet(page);

    await test.step("A whitespace-only note is required", async () => {
      await notesField(sheet).fill("   ");
      await sheet.getByRole("button", { name: "Save" }).click();
      await expect(getFieldErrorMessage(notesField(sheet))).toHaveText(
        "This field is required",
      );
    });

    await test.step("A future service date is refused", async () => {
      const nextYear = new Date(new Date().getFullYear() + 1, 0, 15);
      await pickCalendarDate(page, serviceDateTrigger(sheet), nextYear);
      await notesField(sheet).fill(faker.lorem.sentence());
      await sheet.getByRole("button", { name: "Save" }).click();
      await expect(
        sheet.getByText("Service date must be set to today or a past date"),
      ).toBeVisible();
    });

    await test.step("Nothing is saved", async () => {
      await page.keyboard.press("Escape");
      await expect(sheet).toBeHidden();
      await page.reload();
      await expect(
        serviceCard(page).getByText("No service history available"),
      ).toBeVisible();
    });
  });

  test("a forbidden service history shows the load error", async ({ page }) => {
    const isHistory = (url: URL) =>
      url.pathname.endsWith(`/device/${deviceId}/service_history/`);
    await page.route(isHistory, (route) =>
      route.request().method() === "GET"
        ? route.fulfill({
            status: 403,
            json: { detail: "You do not have permission to access the device" },
          })
        : route.fallback(),
    );
    await page.reload();

    const card = serviceCard(page);
    await expect(
      card.getByText("Unable to load service history. Please try again."),
    ).toBeVisible();
    await expect(card.getByRole("table")).toHaveCount(0);

    await page.unroute(isHistory);
    await card.getByRole("button", { name: "Try Again" }).click();
    await expect(card.getByText("No service history available")).toBeVisible();
    await expect(
      card.getByText("Unable to load service history. Please try again."),
    ).toHaveCount(0);
  });
});
