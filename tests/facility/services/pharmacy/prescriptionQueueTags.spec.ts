import { faker } from "@faker-js/faker";
import { expect, type Page, test } from "@playwright/test";
import {
  openMedications,
  prescriptionsPanel,
} from "tests/facility/patient/encounter/medicine/prescriptionHelpers";
import { apiRequest } from "tests/helper/api";
import { createTagConfig } from "tests/helper/billing";
import { expectAndDismissToast } from "tests/helper/ui";

import {
  createPharmacyPatient,
  type PharmacyPatient,
  prescribe,
  seedMedicine,
} from "./pharmacySetup";

test.use({ storageState: "tests/.auth/user.json" });

const TAGS_UPDATED = "Tags updated successfully";

function queuePath(patient: PharmacyPatient, search: Record<string, string>) {
  return `${patient.pharmacyPath}/medication_requests?${new URLSearchParams(search)}`;
}

/** The queue row of a prescription, found by its View Rx link. */
function prescriptionRow(page: Page, prescriptionId: string) {
  return page.getByRole("row").filter({
    has: page.locator(`a[href$="/prescriptions/${prescriptionId}"]`),
  });
}

const tagPicker = (page: Page) => page.getByRole("menu");

/** The tags of the prescription, as the API returns them. */
async function prescriptionTagIds(
  patient: PharmacyPatient,
  prescriptionId: string,
) {
  const { tags } = await apiRequest<{ tags: { id: string }[] }>(
    "GET",
    `/api/v1/patient/${patient.id}/medication/prescription/${prescriptionId}/`,
  );
  return tags.map(({ id }) => id);
}

test.describe("Tag a prescription from the queue", () => {
  test("adds a tag, finds the prescription by it, and removes it", async ({
    page,
  }) => {
    const patient = await createPharmacyPatient();
    const medicine = await seedMedicine();
    const { prescriptionId } = await prescribe(patient, medicine);
    const tag = await createTagConfig(patient.facilityId, {
      resource: "medication_request_prescription",
      display: `E2E Rx tag ${faker.string.alphanumeric(8)}`,
    });
    const patientQueue = queuePath(patient, {
      patient_external_id: patient.id,
      patient_name: patient.name,
    });
    const row = prescriptionRow(page, prescriptionId);

    await test.step("Add the tag from the row's Tags column", async () => {
      await page.goto(patientQueue);
      await expect(row).toHaveCount(1);
      await row.getByRole("button", { name: "Add Tags" }).click();
      await expect(tagPicker(page)).toBeVisible();
      await tagPicker(page).getByPlaceholder("Search tags").fill(tag.display);
      await tagPicker(page)
        .getByRole("menuitemcheckbox", { name: tag.display })
        .click();
      await expectAndDismissToast(page, TAGS_UPDATED);
      await page.keyboard.press("Escape");
      await expect(tagPicker(page)).toBeHidden();
    });

    await test.step("The row shows the tag", async () => {
      await expect(row.getByText(tag.display, { exact: true })).toBeVisible();
      await expect(row.getByRole("button", { name: "Add Tags" })).toHaveCount(
        0,
      );
      expect(await prescriptionTagIds(patient, prescriptionId)).toEqual([
        tag.id,
      ]);
    });

    await test.step("The encounter's Prescriptions card shows the tag", async () => {
      await openMedications(
        page,
        `/facility/${patient.facilityId}/patient/${patient.id}/encounter/${patient.encounterId}`,
      );
      await expect(
        prescriptionsPanel(page).getByText(tag.display, { exact: true }),
      ).toBeVisible();
    });

    await test.step("The queue's Tags filter finds the prescription", async () => {
      await page.goto(`${patient.pharmacyPath}/medication_requests`);
      await expect(
        page.getByRole("heading", { name: "Prescription Queue" }),
      ).toBeVisible();
      // The queue's filter button is labelled "Filters".
      await page.getByRole("button", { name: "Filters", exact: true }).click();
      await page.getByRole("option", { name: /^Tags$/ }).click();
      await page.getByPlaceholder("Search tags...").fill(tag.display);
      await page
        .getByRole("menuitemcheckbox", { name: tag.display, exact: true })
        .click();
      await page.keyboard.press("Escape");
      await expect(page).toHaveURL(new RegExp(`[?&]tags=${tag.id}`));
      const rows = page
        .getByRole("row")
        .filter({ has: page.getByRole("link", { name: "View Rx" }) });
      await expect(rows).toHaveCount(1);
      await expect(rows).toContainText(patient.name);
      await expect(row).toHaveCount(1);
    });

    await test.step("Remove the tag with the same picker", async () => {
      await page.goto(patientQueue);
      await row.getByRole("button", { name: tag.display }).click();
      await expect(tagPicker(page)).toBeVisible();
      await tagPicker(page)
        .getByRole("menuitemcheckbox", { name: tag.display, checked: true })
        .click();
      await expectAndDismissToast(page, TAGS_UPDATED);
      await page.keyboard.press("Escape");
      await expect(tagPicker(page)).toBeHidden();
      await expect(row.getByRole("button", { name: "Add Tags" })).toBeVisible();
      await expect(row.getByText(tag.display, { exact: true })).toHaveCount(0);
      expect(await prescriptionTagIds(patient, prescriptionId)).toEqual([]);
    });

    await test.step("The tag is gone from the filter and the encounter", async () => {
      await page.goto(queuePath(patient, { tags: tag.id }));
      await expect(page.getByText("No prescriptions found")).toBeVisible();
      await openMedications(
        page,
        `/facility/${patient.facilityId}/patient/${patient.id}/encounter/${patient.encounterId}`,
      );
      await expect(
        prescriptionsPanel(page).getByText("Prescribed by"),
      ).toBeVisible();
      await expect(
        prescriptionsPanel(page).getByText(tag.display, { exact: true }),
      ).toHaveCount(0);
    });
  });
});
