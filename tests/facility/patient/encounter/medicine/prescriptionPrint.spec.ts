import { faker } from "@faker-js/faker";
import { apiRequest } from "tests/helper/api";
import {
  findMedicationProduct,
  prescribeViaApi,
} from "tests/helper/medication";
import {
  printCalls,
  readPrintedText,
  stubWindowPrint,
} from "tests/helper/printPdf";
import { createQuestionnaireEncounter } from "tests/helper/questionnaire";
import { getFacilityId } from "tests/support/facilityId";
import { expect, test, type Page } from "tests/test";

import {
  fixtureUser,
  loadedPrescriptionCards,
  RX_MEDICINES,
} from "./prescriptionHelpers";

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

test.describe("Prescription print pages", () => {
  let facilityId: string;
  let patientId: string;
  let encounterId: string;
  let patientName: string;
  let facilityName: string;

  test.beforeEach(async ({ page }) => {
    facilityId = getFacilityId();
    ({ patientId, encounterId } =
      await createQuestionnaireEncounter(facilityId));
    patientName = (
      await apiRequest<{ name: string }>("GET", `/api/v1/patient/${patientId}/`)
    ).name;
    facilityName = (
      await apiRequest<{ name: string }>(
        "GET",
        `/api/v1/facility/${facilityId}/`,
      )
    ).name;
    await stubWindowPrint(page, { canShare: false });
  });

  /** Waits for the print preview to build its PDF and returns its text. */
  async function printedText(page: Page) {
    await expect(page.getByRole("button", { name: /^Print/ })).toBeEnabled();
    return readPrintedText(page);
  }

  test("Print All lists every prescription's medicines and prints them", async ({
    page,
  }) => {
    const doctor = await fixtureUser("care-doctor");
    const rxNote = `Review on Monday ${faker.string.alphanumeric(6)}`;
    await prescribeViaApi({
      patientId,
      encounterId,
      medication: RX_MEDICINES.senna,
      requester: doctor.id,
      frequency: "BID",
      bounds: { bounds_duration: { value: "5", unit: "d" } },
      prescription: {
        alternateIdentifier: `E2E-${faker.string.alphanumeric(12)}`,
        note: rxNote,
      },
    });
    await prescribeViaApi({
      patientId,
      encounterId,
      medication: RX_MEDICINES.zinc,
    });

    await test.step("Print All opens the print page", async () => {
      await openPrescriptions(page, facilityId, patientId, encounterId);
      await loadedPrescriptionCards(page, 2);
      await page.getByRole("link", { name: "Print All Prescriptions" }).click();
      await expect(page).toHaveURL(
        new RegExp(`/encounter/${encounterId}/prescriptions/print$`),
      );
    });

    await test.step("The PDF lists each prescription, newest first", async () => {
      const text = await printedText(page);
      // Newest first, each with its prescriber, note and medicines.
      for (const expected of [
        facilityName,
        `Patient : ${patientName}`,
        "2 Prescriptions",
        "[1 of 2]",
        `1 ${RX_MEDICINES.zinc.display} 1 tablets QD (Once a day) 1 day`,
        `[2 of 2] `,
        `Prescribed by: ${doctor.name} Note: ${rxNote}`,
        "# Medicine Dosage Frequency Duration Instructions",
        `1 ${RX_MEDICINES.senna.display} 1 tablets 1-0-1 (Twice a day) 5 days`,
        "This is a computer generated prescription.",
      ]) {
        expect(text).toContain(expected);
      }
      expect(text.indexOf(RX_MEDICINES.zinc.display)).toBeLessThan(
        text.indexOf(RX_MEDICINES.senna.display),
      );
    });

    await test.step("Print prints the PDF", async () => {
      await page.getByRole("button", { name: /^Print/ }).click();
      await expect.poll(() => printCalls(page)).toHaveLength(1);
    });
  });

  test("Print Prescription prints only that prescription's medicines", async ({
    page,
  }) => {
    const rx = `E2E-${faker.string.alphanumeric(12)}`;
    const { prescriptionId } = await prescribeViaApi({
      patientId,
      encounterId,
      medication: RX_MEDICINES.senna,
      prescription: { alternateIdentifier: rx },
    });
    // Removed from the prescription: not printed.
    await prescribeViaApi({
      patientId,
      encounterId,
      medication: RX_MEDICINES.zinc,
      status: "entered_in_error",
      prescription: { alternateIdentifier: rx },
    });
    await prescribeViaApi({
      patientId,
      encounterId,
      medication: RX_MEDICINES.doxepin,
    });

    await test.step("Print Prescription on the senna card opens its print page", async () => {
      await openPrescriptions(page, facilityId, patientId, encounterId);
      const cards = await loadedPrescriptionCards(page, 2);
      // Newest first: the senna prescription is the second card.
      expect(cards[1]).toContain(RX_MEDICINES.senna.display);
      await page.getByRole("button", { name: "More Actions" }).nth(1).click();
      await page.getByRole("menuitem", { name: "Print Prescription" }).click();
      await expect(page).toHaveURL(
        new RegExp(`/prescription/${prescriptionId}/print$`),
      );
    });

    await test.step("The PDF has only that prescription's medicines", async () => {
      const text = await printedText(page);
      expect(text).toContain(`Patient : ${patientName}`);
      // A single prescription names the encounter's date and has no count.
      expect(text).toMatch(/Encounter Date : \d{2} \w{3} \d{4}, \w+day/);
      expect(text).not.toContain("Prescriptions");
      expect(text).not.toContain(" of 2]");
      expect(text).toContain(
        `1 ${RX_MEDICINES.senna.display} 1 tablets QD (Once a day) 1 day`,
      );
      expect(text).not.toContain(RX_MEDICINES.zinc.display);
      expect(text).not.toContain(RX_MEDICINES.doxepin.display);
    });
  });

  test("a dose with three decimals is printed as prescribed", async ({
    page,
  }) => {
    await prescribeViaApi({
      patientId,
      encounterId,
      medication: RX_MEDICINES.senna,
      dose: { value: "0.125" },
    });

    await page.goto(
      `/facility/${facilityId}/patient/${patientId}/encounter/${encounterId}/prescriptions/print`,
    );
    expect(await printedText(page)).toContain(
      `1 ${RX_MEDICINES.senna.display} 0.125 tablets QD (Once a day) 1 day`,
    );
  });

  test("the print-all page of an encounter without prescriptions says so", async ({
    page,
  }) => {
    await test.step("Open the print-all page", async () => {
      await page.goto(
        `/facility/${facilityId}/patient/${patientId}/encounter/${encounterId}/prescriptions/print`,
      );
    });

    await test.step("The page says there are no prescriptions", async () => {
      await expect(page.getByText("No prescriptions found")).toBeVisible();
      await expect(page.getByRole("button", { name: /^Print/ })).toHaveCount(0);
    });
  });
});
