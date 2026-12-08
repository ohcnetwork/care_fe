import { faker } from "@faker-js/faker";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { apiRequest } from "tests/helper/api";
import { createTagConfig } from "tests/helper/billing";
import { expectToast } from "tests/helper/ui";

import {
  createPharmacyPatient,
  getPrescriber,
  type PharmacyPatient,
  prescribe,
  prescriptionStatus,
  seedMedicine,
} from "./pharmacySetup";

test.use({ storageState: "tests/.auth/user.json" });

/**
 * Prescribes a new medicine for a new patient and tags the prescription with
 * a new tag, so the queue filtered by that tag lists only this prescription
 * while it keeps its all-patients view.
 */
async function taggedPrescription() {
  const patient = await createPharmacyPatient();
  const medicine = await seedMedicine();
  const { prescriptionId } = await prescribe(patient, medicine);
  const tag = await createTagConfig(patient.facilityId, {
    resource: "medication_request_prescription",
    display: `E2E Rx ${faker.string.alphanumeric(8)}`,
  });
  await apiRequest(
    "POST",
    `/api/v1/patient/${patient.id}/medication/prescription/${prescriptionId}/set_tags/`,
    { tags: [{ tag: tag.id }] },
  );
  return { patient, prescriptionId, tag };
}

function queueUrl(patient: PharmacyPatient, search: Record<string, string>) {
  return `${patient.pharmacyPath}/medication_requests?${new URLSearchParams(search)}`;
}

/** The queue row of a prescription, found by its View Rx link. */
function prescriptionRow(page: Page, prescriptionId: string) {
  return page.getByRole("row").filter({
    has: page.locator(`a[href$="/prescriptions/${prescriptionId}"]`),
  });
}

/** The row's actions menu: the menu button of its Actions cell (the tags have their own). */
function rowMenu(row: Locator) {
  return row.getByRole("cell").last().locator('[aria-haspopup="menu"]');
}

test.describe("Open the prescription queue", () => {
  test("a row shows the patient, prescriber, encounter and tags; Bill Now only for all patients", async ({
    page,
  }) => {
    const { patient, prescriptionId, tag } = await taggedPrescription();
    const prescriber = await getPrescriber();

    await page.goto(queueUrl(patient, { tags: tag.id }));
    await expect(
      page.getByRole("heading", { name: "Prescription Queue" }),
    ).toBeVisible();
    await expect(
      page.getByRole("tab", { name: "Billing Pending", exact: true }),
    ).toHaveAttribute("aria-selected", "true");
    await expect(page.getByRole("columnheader")).toHaveText([
      "Patient Name",
      "Encounter / Status / Location",
      "Tags",
      "Actions",
    ]);

    const row = page.getByRole("row").filter({ hasText: patient.name });
    await expect(row).toHaveCount(1);
    const cells = row.getByRole("cell");
    await expect(cells.nth(0)).toContainText(
      `${patient.name}${prescriber.name} · `,
    );
    await expect(cells.nth(1)).toHaveText("AmbulatoryIn Progress");
    await expect(cells.nth(2)).toContainText(tag.display);
    await expect(row.getByRole("link", { name: "View Rx" })).toHaveAttribute(
      "href",
      `${patient.pharmacyPath}/medication_requests/patient/${patient.id}/prescriptions/${prescriptionId}`,
    );
    await expect(row.getByRole("link", { name: "Bill Now" })).toHaveAttribute(
      "href",
      `${patient.pharmacyPath}/medication_requests/patient/${patient.id}/bill/prescriptions/${prescriptionId}`,
    );

    await test.step("The patient's own view selects prescriptions instead", async () => {
      await cells.nth(0).click();
      await expect(page).toHaveURL(
        new RegExp(`[?&]patient_external_id=${patient.id}`),
      );
      await expect(
        page.getByText("Select prescriptions to bill"),
      ).toBeVisible();
      const patientRow = prescriptionRow(page, prescriptionId);
      await expect(
        patientRow.getByRole("checkbox", { name: "Select prescription" }),
      ).toBeChecked();
      await expect(
        patientRow.getByRole("link", { name: "Bill Now" }),
      ).toHaveCount(0);
    });
  });

  test("marks a prescription complete from the queue", async ({ page }) => {
    const { patient, prescriptionId, tag } = await taggedPrescription();

    await page.goto(queueUrl(patient, { tags: tag.id }));
    const row = prescriptionRow(page, prescriptionId);
    await rowMenu(row).click();
    await page
      .getByRole("menuitem", { name: "Mark Prescription Complete" })
      .click();
    await expectToast(page, "Prescription completed successfully");

    await test.step("It leaves Billing Pending", async () => {
      await expect(page.getByText("No prescriptions found")).toBeVisible();
      await expect(
        page.getByText("No prescription in queue for this location"),
      ).toBeVisible();
      expect(await prescriptionStatus(patient, prescriptionId)).toBe(
        "completed",
      );
    });

    await test.step("It is listed under Completed, and can't be billed or completed again", async () => {
      await page.getByRole("tab", { name: "Completed", exact: true }).click();
      await expect(row).toHaveCount(1);
      await expect(row.getByRole("link", { name: "Bill Now" })).toHaveCount(0);
      await rowMenu(row).click();
      await expect(
        page.getByRole("menuitem", { name: "Mark Prescription Complete" }),
      ).toHaveAttribute("aria-disabled", "true");
      await page.keyboard.press("Escape");
    });
  });

  test("the patient view selects the prescriptions to bill", async ({
    page,
  }) => {
    const patient = await createPharmacyPatient();
    const medicine = await seedMedicine();
    const first = await prescribe(patient, medicine);
    const second = await prescribe(patient, medicine);
    const ids = [first.prescriptionId, second.prescriptionId];

    await page.goto(
      queueUrl(patient, {
        patient_external_id: patient.id,
        patient_name: patient.name,
      }),
    );
    await expect(page.getByText("Select prescriptions to bill")).toBeVisible();
    const selectAll = page.getByRole("checkbox", { name: "Select All" });
    const rowCheckbox = (id: string) =>
      prescriptionRow(page, id).getByRole("checkbox", {
        name: "Select prescription",
      });
    const links = {
      preview: page.getByRole("link", { name: "Preview Selected Rx" }),
      print: page.getByRole("link", { name: "Print Selected Rx" }),
      bill: page.getByRole("link", { name: "Bill Selected Rx" }),
    };
    const base = `${patient.pharmacyPath}/medication_requests/patient/${patient.id}`;
    /** Checks each link opens its page for exactly the selected prescriptions. */
    const expectLinksFor = async (selected: string[]) => {
      const expected = [...selected].sort().join(",");
      for (const [link, pattern] of [
        [links.preview, new RegExp(`^${base}/prescriptions/([^/]+)$`)],
        [links.print, new RegExp(`^${base}/prescriptions/([^/]+)/print$`)],
        [links.bill, new RegExp(`^${base}/bill/prescriptions/([^/]+)$`)],
      ] as const) {
        const href = decodeURIComponent((await link.getAttribute("href"))!);
        const linked = href.match(pattern)?.[1];
        expect(linked?.split(",").sort().join(","), href).toBe(expected);
      }
    };

    await test.step("Every prescription is selected at first", async () => {
      await expect(page.getByRole("row")).toHaveCount(3);
      await expect(rowCheckbox(first.prescriptionId)).toBeChecked();
      await expect(rowCheckbox(second.prescriptionId)).toBeChecked();
      await expect(selectAll).toBeChecked();
      await expectLinksFor(ids);
    });

    await test.step("Unticking a prescription leaves it out of the links", async () => {
      await rowCheckbox(first.prescriptionId).uncheck();
      await expect(selectAll).not.toBeChecked();
      await expectLinksFor([second.prescriptionId]);
    });

    await test.step("With nothing selected, the links are hidden", async () => {
      await rowCheckbox(second.prescriptionId).uncheck();
      for (const link of Object.values(links)) await expect(link).toBeHidden();
    });

    await test.step("Select All selects them again", async () => {
      await selectAll.check();
      await expect(rowCheckbox(first.prescriptionId)).toBeChecked();
      await expect(rowCheckbox(second.prescriptionId)).toBeChecked();
      await expect(links.bill).toBeVisible();
      await expectLinksFor(ids);
    });
  });

  test("a patient with no prescriptions shows No prescriptions found", async ({
    page,
  }) => {
    const patient = await createPharmacyPatient();

    await page.goto(
      queueUrl(patient, {
        patient_external_id: patient.id,
        patient_name: patient.name,
      }),
    );
    await expect(page.getByText("No prescriptions found")).toBeVisible();
    await expect(
      page.getByText("No prescription in queue for this location"),
    ).toBeVisible();
    await expect(page.getByRole("table")).toHaveCount(0);
  });
});
