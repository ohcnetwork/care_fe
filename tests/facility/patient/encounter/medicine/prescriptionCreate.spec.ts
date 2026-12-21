import { faker } from "@faker-js/faker";
import { expect, type Page, test } from "@playwright/test";
import {
  createQuestionnaireEncounter,
  submitAndExpectSuccess,
} from "tests/helper/questionnaire";
import { getFacilityId } from "tests/support/facilityId";

import {
  addMedicineToForm,
  expectCardToContain,
  fillDoseAndFrequency,
  fixtureUser,
  listEncounterPrescriptions,
  loadedPrescriptionCards,
  openMedications,
  prescriptionsPanel,
  RX_MEDICINES,
} from "./prescriptionHelpers";
import { frequencies, instructions } from "./prescriptionTestData";

test.use({ storageState: "tests/.auth/user.json" });

test.describe("Create Patient Prescription", () => {
  let facilityId: string;
  let patientId: string;
  let encounterId: string;
  let encounterUrl: string;

  test.beforeEach(async ({ page }) => {
    // Each test prescribes in its own encounter.
    facilityId = getFacilityId();
    ({ patientId, encounterId } =
      await createQuestionnaireEncounter(facilityId));
    encounterUrl = `/facility/${facilityId}/patient/${patientId}/encounter/${encounterId}`;
    await openMedications(page, encounterUrl);
  });

  /** Opens the Medication Request form from Create on the Prescriptions sub-tab. */
  async function openCreate(page: Page) {
    await prescriptionsPanel(page)
      .getByRole("link", { name: "Create" })
      .click();
    await expect(
      page.getByRole("combobox").filter({ hasText: /Add Medication/i }),
    ).toBeVisible();
  }

  /** After a save the form returns to Overview; then open the Medications tab. */
  async function backToPrescriptions(page: Page) {
    await expect(page).toHaveURL(
      new RegExp(`/encounter/${encounterId}/updates`),
    );
    await page.getByRole("tab", { name: "Medications" }).click();
    await expect(prescriptionsPanel(page)).toBeVisible();
  }

  /**
   * Prescribes one medicine with a dose, a frequency, an instruction and a
   * note, saves, and returns to the Prescriptions sub-tab.
   */
  async function prescribeOne(page: Page, tablets: string, notes: string) {
    const frequency = faker.helpers.arrayElement(frequencies);
    const instruction = faker.helpers.arrayElement(instructions);
    await openCreate(page);
    await addMedicineToForm(page, RX_MEDICINES.senna);
    await fillDoseAndFrequency(page, tablets, frequency);
    await page.getByTitle("Show Advanced Fields").first().click();
    await page
      .getByRole("button", { name: "No instructions selected" })
      .last()
      .click();
    await page.getByRole("option", { name: instruction }).click();
    await page
      .getByPlaceholder("Enter additional notes", { exact: true })
      .fill(notes);
    // Prescriptions are authored on the v2 fill page — its primary action
    // is "Save Changes" (see fill/FillHeader.tsx).
    await submitAndExpectSuccess(page);
    await backToPrescriptions(page);
    return { frequency, instruction };
  }

  test("Add medication to patient prescription", async ({ page }) => {
    // Use a non-unit dose (value !== 1) so the dosage is highlighted
    const dosage = faker.number.int({ min: 2, max: 100 }).toString();
    const notes = `Highlighted dosage ${faker.string.uuid()}`;
    const admin = await fixtureUser("admin");

    const { frequency, instruction } =
      await test.step("Fill and save the prescription", async () =>
        prescribeOne(page, dosage, notes));

    await test.step("Verify the highlighted dosage in the prescription", async () => {
      const prescriptions = prescriptionsPanel(page);
      const [card] = await loadedPrescriptionCards(page, 1);
      expectCardToContain(
        card,
        `Prescribed by ${admin.name}`,
        "(1 items)",
        RX_MEDICINES.senna.display,
      );
      // The cell with the dose, schedule, instructions and note of the medication
      const dosageCell = prescriptions
        .getByText(notes, { exact: true })
        .locator("..");
      await expect(dosageCell).toHaveCount(1);
      await expect(dosageCell).toContainText(frequency.display);
      await expect(dosageCell).toContainText(instruction);
      await expect(dosageCell).toHaveText(new RegExp(`^${dosage} tablets `));
      // Non-unit dosages (value !== 1) are shown on a coloured background.
      await expect(
        dosageCell.getByText(`${dosage} tablets`, { exact: true }),
      ).not.toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
    });
  });

  test("Unit dosage is not highlighted in patient prescription", async ({
    page,
  }) => {
    const notes = `Unit dosage ${faker.string.uuid()}`;

    const { frequency, instruction } =
      await test.step("Fill and save the prescription", async () =>
        prescribeOne(page, "1", notes));

    await test.step("Verify the unit dosage is not highlighted", async () => {
      const prescriptions = prescriptionsPanel(page);
      const [card] = await loadedPrescriptionCards(page, 1);
      expectCardToContain(card, RX_MEDICINES.senna.display);
      const dosageCell = prescriptions
        .getByText(notes, { exact: true })
        .locator("..");
      await expect(dosageCell).toHaveCount(1);
      await expect(dosageCell).toContainText(frequency.display);
      await expect(dosageCell).toContainText(instruction);
      await expect(dosageCell).toHaveText(/^1 tablets /);
      // Unit dosages (value === 1) have no background.
      await expect(
        dosageCell.getByText("1 tablets", { exact: true }),
      ).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
    });
  });

  test("two medicines saved together form one prescription with its note", async ({
    page,
  }) => {
    const admin = await fixtureUser("admin");
    const rxNote = `Recheck in three days ${faker.string.alphanumeric(6)}`;

    await openCreate(page);
    await addMedicineToForm(page, RX_MEDICINES.senna);
    await fillDoseAndFrequency(page, "2", {
      input: "1-0-1",
      display: "1-0-1 (Twice a day)",
    });
    await addMedicineToForm(page, RX_MEDICINES.zinc);
    await fillDoseAndFrequency(page, "1", {
      input: "1-1-1",
      display: "1-1-1 (Thrice a day)",
    });
    await page.getByRole("textbox", { name: "Note", exact: true }).fill(rxNote);
    await submitAndExpectSuccess(page);
    await backToPrescriptions(page);

    await test.step("One new card holds both medicines and the note", async () => {
      const [card] = await loadedPrescriptionCards(page, 1);
      expectCardToContain(
        card,
        `Prescribed by ${admin.name}`,
        "(2 items)",
        `Note ${rxNote}`,
        `${RX_MEDICINES.senna.display} 2 tablets × 1-0-1 (Twice a day)`,
        `${RX_MEDICINES.zinc.display} 1 tablets × 1-1-1 (Thrice a day)`,
      );
    });

    const prescriptions = await listEncounterPrescriptions(
      patientId,
      encounterId,
    );
    expect(prescriptions).toHaveLength(1);
    expect(prescriptions[0].prescribed_by?.id).toBe(admin.id);
    expect(prescriptions[0].note).toContain(rxNote);
    expect(
      prescriptions[0].medications.map(({ medication }) => medication?.code),
    ).toEqual(
      expect.arrayContaining([RX_MEDICINES.senna.code, RX_MEDICINES.zinc.code]),
    );
    expect(prescriptions[0].medications).toHaveLength(2);
  });
});
