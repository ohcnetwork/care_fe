import { expect, test, type Page } from "@playwright/test";
import {
  findMedicationProduct,
  prescribeViaApi,
} from "tests/helper/medication";
import { createQuestionnaireEncounter } from "tests/helper/questionnaire";
import { getFacilityId } from "tests/support/facilityId";

test.use({ storageState: "tests/.auth/user.json" });

/** Prescribes a fixture medication product and returns the prescription id. */
async function createPrescription(
  patientId: string,
  encounterId: string,
): Promise<string> {
  const product = await findMedicationProduct();
  const { prescriptionId } = await prescribeViaApi({
    patientId,
    encounterId,
    productId: product.id,
  });
  return prescriptionId;
}

async function openPrescriptions(
  page: Page,
  facilityId: string,
  patientId: string,
  encounterId: string,
) {
  await page.goto(
    `/facility/${facilityId}/patient/${patientId}/encounter/${encounterId}/medicines`,
  );
  await expect(
    page.getByRole("link", { name: "Print All Prescriptions" }),
  ).toBeVisible();
}

test.describe("Prescription print shortcut", () => {
  let facilityId: string;
  let patientId: string;
  let encounterId: string;

  test.beforeEach(async () => {
    facilityId = getFacilityId();
    ({ patientId, encounterId } =
      await createQuestionnaireEncounter(facilityId));
  });

  test("P prints all prescriptions of the encounter", async ({ page }) => {
    await createPrescription(patientId, encounterId);
    await openPrescriptions(page, facilityId, patientId, encounterId);

    const printAll = page.getByRole("link", {
      name: "Print All Prescriptions",
    });
    await expect(printAll).toBeEnabled();
    await expect(printAll.locator("[data-shortcut-id]")).toHaveText("P");

    await page.keyboard.press("p");

    await expect(page).toHaveURL(
      new RegExp(`/encounter/${encounterId}/prescriptions/print$`),
    );
  });

  test("Print on a prescription prints only that prescription", async ({
    page,
  }) => {
    const prescriptionId = await createPrescription(patientId, encounterId);
    await openPrescriptions(page, facilityId, patientId, encounterId);

    await page.getByRole("button", { name: "More Actions" }).click();
    await page.getByRole("menuitem", { name: "Print Prescription" }).click();

    await expect(page).toHaveURL(
      new RegExp(`/prescription/${prescriptionId}/print$`),
    );
  });

  test("Print All does nothing without medications", async ({ page }) => {
    await openPrescriptions(page, facilityId, patientId, encounterId);

    const printAll = page.getByRole("link", {
      name: "Print All Prescriptions",
    });
    await expect(printAll).toHaveAttribute("aria-disabled", "true");
    await expect(printAll).toHaveCSS("opacity", "0.5");

    const url = page.url();
    await page.keyboard.press("p");
    // A real click would wait for the link to become enabled.
    await printAll.dispatchEvent("click");

    await expect(page).toHaveURL(url);
  });
});
