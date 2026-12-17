import { faker } from "@faker-js/faker";
import { expect, type Page, test } from "@playwright/test";
import { createRoleUser, newSignedInPage } from "tests/helper/roleUser";
import { filterSelectButton } from "tests/helper/searchParams";
import { expectToast } from "tests/helper/ui";

import {
  createPharmacyPatient,
  dispenseViaApi,
  getPrescriber,
  type PharmacyPatient,
  prescribe,
  prescriptionStatus,
  seedMedicine,
} from "./pharmacySetup";

test.use({ storageState: "tests/.auth/user.json" });

function previewPath(patient: PharmacyPatient, prescriptionIds: string[]) {
  return `${patient.pharmacyPath}/medication_requests/patient/${patient.id}/prescriptions/${prescriptionIds.join(",")}`;
}

async function openPreview(
  page: Page,
  patient: PharmacyPatient,
  prescriptionIds: string[],
) {
  await page.goto(previewPath(patient, prescriptionIds));
  await expect(
    page.getByRole("heading", { name: "Prescription Preview" }),
  ).toBeVisible();
}

/**
 * The ⋮ menu of a prescription card. It has no accessible name; it is the
 * only menu button of the page without text (the Dispense Status filter has
 * its label).
 */
function prescriptionMenu(page: Page) {
  return page
    .getByRole("main")
    .locator('button[aria-haspopup="menu"]')
    .filter({ hasNotText: /\S/ });
}

/** "Total Rx: n · Complete: n · Partial: n · Incomplete: n" */
function counts(page: Page) {
  return page.getByText(/^Total Rx: \d+/).locator("..");
}

test.describe("Preview a patient's prescriptions", () => {
  test("completes and reactivates a prescription", async ({ page }) => {
    const patient = await createPharmacyPatient();
    const medicine = await seedMedicine();
    const prescriber = await getPrescriber();
    const note = `Take after food ${faker.string.alphanumeric(6)}`;
    const { prescriptionId } = await prescribe(patient, medicine, {
      frequency: "QD",
      bounds: { bounds_duration: { value: "3", unit: "d" } },
      prescription: { note },
    });
    const startBilling = page.getByRole("link", { name: /^Start Billing/ });
    const completedBadge = page.getByText("Completed", { exact: true });

    await openPreview(page, patient, [prescriptionId]);

    await test.step("The card shows the prescription", async () => {
      await expect(
        page.getByRole("heading", { name: patient.name }),
      ).toBeVisible();
      await expect(
        page.getByText(`Prescribed by ${prescriber.name}`),
      ).toBeVisible();
      await expect(page.getByText("(1 items)")).toBeVisible();
      await expect(page.getByText(note)).toBeVisible();
      await expect(
        page.getByText(medicine.productKnowledge.name, { exact: true }),
      ).toBeVisible();
      await expect(page.getByText("3 tablets", { exact: true })).toBeVisible();
      await expect(page.getByText("Incomplete", { exact: true })).toBeVisible();
      await expect(counts(page)).toHaveText(
        "Total Rx: 1 · Complete: 0 · Partial: 0 · Incomplete: 1",
      );
      await expect(startBilling).toBeVisible();
      await expect(completedBadge).toHaveCount(0);
    });

    await test.step("Mark as Completed", async () => {
      await prescriptionMenu(page).click();
      await page.getByRole("menuitem", { name: "Mark as Completed" }).click();
      await expectToast(page, "Prescription completed successfully");
      await expect(completedBadge).toBeVisible();
      await expect(startBilling).toBeHidden();
      expect(await prescriptionStatus(patient, prescriptionId)).toBe(
        "completed",
      );
    });

    await test.step("A completed prescription can only be reactivated", async () => {
      await prescriptionMenu(page).click();
      await expect(
        page.getByRole("menuitem", { name: "Bill Prescription" }),
      ).toHaveCount(0);
      await expect(
        page.getByRole("menuitem", { name: "Cancel Prescription" }),
      ).toHaveCount(0);
      await page
        .getByRole("menuitem", { name: "Reactivate Prescription" })
        .click();
      await expectToast(page, "Prescription reactivated successfully");
      await expect(completedBadge).toHaveCount(0);
      await expect(startBilling).toBeVisible();
      expect(await prescriptionStatus(patient, prescriptionId)).toBe("active");
    });

    await test.step("The prescription is back under Billing Pending", async () => {
      await page.goto(
        `${patient.pharmacyPath}/medication_requests?${new URLSearchParams({
          patient_external_id: patient.id,
          patient_name: patient.name,
        })}`,
      );
      await expect(
        page.getByRole("checkbox", { name: "Select prescription" }),
      ).toBeChecked();
    });
  });

  test("search and Dispense Status filter the medicines", async ({ page }) => {
    const patient = await createPharmacyPatient();
    const partial = await seedMedicine();
    const incomplete = await seedMedicine();
    const partialOrder = await prescribe(patient, partial, {
      frequency: "QD",
      bounds: { bounds_duration: { value: "2", unit: "d" } },
    });
    const incompleteOrder = await prescribe(patient, incomplete);
    // 1 of the 2 tablets, not fully dispensed
    await dispenseViaApi(patient, partial, {
      requestId: partialOrder.id,
      fullyDispensed: false,
    });
    const partialName = page.getByText(partial.productKnowledge.name, {
      exact: true,
    });
    const incompleteName = page.getByText(incomplete.productKnowledge.name, {
      exact: true,
    });
    const noMedications = page.getByText("No Medications", { exact: true });

    await openPreview(page, patient, [
      partialOrder.prescriptionId,
      incompleteOrder.prescriptionId,
    ]);
    await expect(counts(page)).toHaveText(
      "Total Rx: 2 · Complete: 0 · Partial: 1 · Incomplete: 1",
    );
    await expect(partialName).toBeVisible();
    await expect(incompleteName).toBeVisible();
    await expect(page.getByText("Partial", { exact: true })).toBeVisible();
    await expect(page.getByText("Incomplete", { exact: true })).toBeVisible();

    await test.step("Search shows only the matching medicine", async () => {
      const search = page.getByPlaceholder("Search Medications");
      await search.fill(partial.productKnowledge.name.toLowerCase());
      await expect(partialName).toBeVisible();
      await expect(incompleteName).toBeHidden();
      // The other prescription's card stays, with nothing to show
      await expect(noMedications).toHaveCount(1);
      await search.clear();
      await expect(incompleteName).toBeVisible();
      await expect(noMedications).toHaveCount(0);
    });

    await test.step("Dispense Status shows only medicines with that status", async () => {
      const status = filterSelectButton(page, "Dispense Status");
      await status.click();
      await page
        .getByRole("menuitemradio", { name: "Partial", exact: true })
        .click();
      await expect(partialName).toBeVisible();
      await expect(incompleteName).toBeHidden();
      await expect(noMedications).toHaveCount(1);

      await status.click();
      await page
        .getByRole("menuitemradio", { name: "Incomplete", exact: true })
        .click();
      await expect(partialName).toBeHidden();
      await expect(incompleteName).toBeVisible();

      await status.click();
      await page
        .getByRole("menuitemradio", { name: "Complete", exact: true })
        .click();
      await expect(noMedications).toHaveCount(2);
      // The counts are of the prescriptions, not of what the filter shows
      await expect(counts(page)).toHaveText(
        "Total Rx: 2 · Complete: 0 · Partial: 1 · Incomplete: 1",
      );
    });
  });

  test("Show all adds the patient's other unbilled prescriptions; Start Billing opens Bill Medications", async ({
    page,
  }) => {
    const patient = await createPharmacyPatient();
    const first = await seedMedicine();
    const second = await seedMedicine();
    const firstOrder = await prescribe(patient, first);
    const secondOrder = await prescribe(patient, second);

    await openPreview(page, patient, [firstOrder.prescriptionId]);
    await expect(
      page.getByText("This patient has 1 other unbilled prescriptions"),
    ).toBeVisible();
    await expect(counts(page)).toContainText("Total Rx: 1");

    await page.getByRole("link", { name: "Show all" }).click();
    await expect(counts(page)).toContainText("Total Rx: 2");
    await expect(page).toHaveURL(
      new RegExp(
        `/prescriptions/(${firstOrder.prescriptionId}(,|%2C)${secondOrder.prescriptionId}|${secondOrder.prescriptionId}(,|%2C)${firstOrder.prescriptionId})$`,
      ),
    );
    await expect(
      page.getByText(/This patient has \d+ other unbilled prescriptions/),
    ).toBeHidden();
    await expect(
      page.getByText(second.productKnowledge.name, { exact: true }),
    ).toBeVisible();

    await page.getByRole("link", { name: /^Start Billing/ }).click();
    // The patient has no account yet; billing will create one
    await page
      .getByRole("alertdialog", { name: "No active account found" })
      .getByRole("button", { name: /Create Account/ })
      .click();
    await expect(
      page.getByRole("heading", { name: "Bill Medications" }),
    ).toBeVisible();
    await expect(page).toHaveURL(/\/bill\/prescriptions\//);
    // One auto-selected lot for each prescribed medicine
    await expect(page.getByRole("spinbutton")).toHaveCount(2);
    await expect(
      page.getByText(first.productKnowledge.name, { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByText(second.productKnowledge.name, { exact: true }),
    ).toBeVisible();
  });

  test("a pharmacist cannot cancel a prescription; a clinician can", async ({
    page,
    browser,
  }) => {
    const patient = await createPharmacyPatient();
    const medicine = await seedMedicine();
    const { prescriptionId } = await prescribe(patient, medicine);
    const pharmacist = await createRoleUser({ role: "Pharmacist" });

    await test.step("The pharmacist is refused", async () => {
      const { context, page: pharmacistPage } = await newSignedInPage(
        browser,
        pharmacist,
      );
      try {
        await openPreview(pharmacistPage, patient, [prescriptionId]);
        await prescriptionMenu(pharmacistPage).click();
        await pharmacistPage
          .getByRole("menuitem", { name: "Cancel Prescription" })
          .click();
        await expectToast(
          pharmacistPage,
          "You do not have permission to update medication request prescription",
        );
        await expect(
          pharmacistPage.getByText("Cancelled", { exact: true }),
        ).toHaveCount(0);
        await expect(
          pharmacistPage.getByRole("link", { name: /^Start Billing/ }),
        ).toBeVisible();
        expect(await prescriptionStatus(patient, prescriptionId)).toBe(
          "active",
        );
      } finally {
        await context.close();
      }
    });

    await test.step("A user who writes the encounter's clinical data cancels it", async () => {
      await openPreview(page, patient, [prescriptionId]);
      await prescriptionMenu(page).click();
      await page.getByRole("menuitem", { name: "Cancel Prescription" }).click();
      await expectToast(page, "Prescription cancelled successfully");
      await expect(page.getByText("Cancelled", { exact: true })).toBeVisible();
      await expect(
        page.getByRole("link", { name: /^Start Billing/ }),
      ).toBeHidden();
      expect(await prescriptionStatus(patient, prescriptionId)).toBe(
        "cancelled",
      );
    });
  });
});
