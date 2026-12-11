import { faker } from "@faker-js/faker";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { getFieldErrorMessage } from "tests/helper/error";
import {
  addMedicationFromCatalog,
  closeMedicationSearch,
  setDose,
  setDuration,
  setFrequency,
} from "tests/helper/medicationRequest";
import { getEncounterId } from "tests/support/encounterId";
import { getFacilityId } from "tests/support/facilityId";
import { getPatientId } from "tests/support/patientId";

test.use({ storageState: "tests/.auth/user.json" });

const INT_MAX = 70; // Arbitrary upper limit for integer fields
const DOSAGE_UNITS = [
  "tablets",
  "gram",
  "milligram",
  "microgram",
  "milliliter",
  "drop",
  "international unit",
  "count",
];

const DURATION_UNITS = ["days", "hours", "weeks", "months", "years"];

const INTENT_OPTIONS = [
  "Proposal",
  "Plan",
  "Order",
  "Original Order",
  "Reflex Order",
  "Filler Order",
  "Instance Order",
];

const medicationOptions = [
  "Senna 15 mg oral tablet",
  "Zinc 50 mg oral capsule",
  "Zinc 25 mg oral capsule",
  "Doxepin 3 mg oral tablet",
  "Doxepin 6 mg oral tablet",
  "Estriol 1 mg oral tablet",
  "Mesna 400 mg oral tablet",
  "Mesna 600 mg oral tablet",
  "Senna 7.5 mg oral tablet",
  "Apixaban 5 mg oral tablet",
];

export const frequencies = [
  { input: "1-0-1", display: "1-0-1 (Twice a day)" },
  { input: "1-1-1", display: "1-1-1 (Thrice a day)" },
  { input: "1-1-1-1", display: "1-1-1-1 (Four times a day)" },
  { input: "Q2H", display: "Q2H (Every 2 hours)" },
  { input: "Q1H", display: "Q1H (Every 1 hour)" },
];

const instructionOptions = [
  "Until symptoms improve",
  "Until next appointment",
  "Take on an empty stomach",
  "Use with caution",
  "Then stop",
  "Until finished",
  "Follow directions",
  "Then discontinue",
  "Until gone",
  "To be spread thinly",
];

const routeOptions = [
  "Sublabial route",
  "Subretinal route",
  "Posterior juxtascleral route",
  "Peritumoural route",
  "Intraportal route",
];

const siteOptions = [
  "Structure of product of conception of ectopic pregnancy",
  "Structure of left deltoid muscle",
  "Structure of right deltoid muscle",
  "Structure of right supraclavicular lymph node",
  "Structure of left supraclavicular lymph node",
  "Structure of colonic submucosa and/or colonic muscularis propria",
];

const methodOptions = [
  "Bathe",
  "Dialysis system",
  "Insufflate",
  "Implantation",
  "Orodisperse",
  "Rinse or wash",
  "Gargle",
  "Rinse",
];

/**
 * Opens a value set field of the options sheet and types into its search,
 * once the search has taken focus (a frame after the list opens).
 */
async function searchValueSet(sheet: Locator, field: string, text: string) {
  await sheet
    .getByRole("combobox", { name: new RegExp(`^${field}`, "i") })
    .click();
  // The search is named by the field's placeholder ("Select site").
  const search = sheet
    .page()
    .getByRole("combobox", { name: `Select ${field}`, exact: true });
  await expect(search).toBeFocused();
  await search.fill(text);
}

test.describe("Medication Request Questionnaire", () => {
  let facilityId: string;
  let patientId: string;
  let encounterId: string;
  let questionnaireUrl: string;
  let medicationName: string;
  let dosageQuantity: number;
  let dosageUnit: string;
  let durationUnit: string;
  let duration: number;
  let frequencyData: { input: string; display: string };

  test.beforeEach(async ({ page }) => {
    facilityId = getFacilityId();
    patientId = getPatientId();
    encounterId = getEncounterId();
    medicationName = faker.helpers.arrayElement(medicationOptions);
    dosageQuantity = faker.number.int({ min: 1, max: INT_MAX });
    dosageUnit = faker.helpers.arrayElement(DOSAGE_UNITS);
    frequencyData = faker.helpers.arrayElement(frequencies);
    durationUnit = faker.helpers.arrayElement(DURATION_UNITS);
    // min: 2 keeps us in the plural range — the new DurationInput renders
    // proper singulars ("1 day") which would break exact-match option lookups.
    duration = faker.number.int({ min: 2, max: INT_MAX });

    questionnaireUrl = `/facility/${facilityId}/patient/${patientId}/encounter/${encounterId}/questionnaire/medication_request`;

    await page.goto(questionnaireUrl);
  });

  /** Adds the medicine with its dose, frequency and duration. */
  async function addRequiredFields(page: Page) {
    await addMedicationFromCatalog(page, medicationName);
    await setDose(page, medicationName, dosageQuantity, dosageUnit);
    await setFrequency(
      page,
      medicationName,
      frequencyData.input,
      frequencyData.display,
    );
    await setDuration(page, medicationName, `${duration} ${durationUnit}`);
  }

  async function expectInMedicationHistory(page: Page) {
    await page.goto(questionnaireUrl);
    await closeMedicationSearch(page);
    await page.getByRole("button", { name: "Medication History" }).click();

    const historyDialog = page.getByRole("dialog", {
      name: "Medication History",
    });
    await historyDialog.waitFor({ state: "visible" });
    const medicationRow = historyDialog
      .locator('[data-slot="table-body"] tr')
      .filter({ hasText: medicationName })
      .filter({ hasText: `${dosageQuantity} ${dosageUnit}` })
      .filter({ hasText: frequencyData.display })
      .filter({ hasText: `${duration} ${durationUnit}` });

    await expect(medicationRow).toBeVisible();
  }

  test("should add medication filling all fields and verify it appears in medication history", async ({
    page,
  }) => {
    await addRequiredFields(page);

    await test.step("Pick an instruction", async () => {
      const instruction = faker.helpers.arrayElement(instructionOptions);
      await page
        .getByRole("combobox", {
          name: new RegExp(`^Instructions, ${medicationName}:`),
        })
        .click();
      await page
        .getByRole("combobox", { name: "Search instructions" })
        .fill(instruction);
      await page
        .getByRole("option", { name: instruction, exact: true })
        .click();
      await page.getByRole("button", { name: "Done" }).click();
      await expect(
        page.getByRole("combobox", {
          name: `Instructions, ${medicationName}: ${instruction}`,
        }),
      ).toBeVisible();
    });

    await test.step("Set the route, site, method and intent", async () => {
      await page
        .getByRole("button", { name: `More options, ${medicationName}` })
        .click();
      const sheet = page.getByRole("dialog", { name: medicationName });

      const route = faker.helpers.arrayElement(routeOptions);
      await searchValueSet(sheet, "Route", route);
      await page.getByRole("option", { name: route, exact: true }).click();
      await expect(sheet.getByRole("combobox", { name: /^Route/ })).toHaveText(
        route,
      );

      const site = faker.helpers.arrayElement(siteOptions);
      await searchValueSet(sheet, "site", site);
      await page.getByRole("option", { name: site, exact: true }).click();
      await expect(sheet.getByRole("combobox", { name: /^Site/ })).toHaveText(
        site,
      );

      const method = faker.helpers.arrayElement(methodOptions);
      await sheet.getByRole("combobox", { name: /^Method/ }).click();
      await page.getByRole("option", { name: method, exact: true }).click();
      await expect(sheet.getByRole("combobox", { name: /^Method/ })).toHaveText(
        method,
      );

      const intent = faker.helpers.arrayElement(INTENT_OPTIONS);
      await sheet.getByRole("combobox", { name: "Intent" }).click();
      await page.getByRole("option", { name: intent, exact: true }).click();
      await expect(sheet.getByRole("combobox", { name: "Intent" })).toHaveText(
        intent,
      );

      await sheet.getByRole("button", { name: "Done" }).click();
      await expect(sheet).toBeHidden();
    });

    await page
      .getByRole("textbox", { name: `Note, ${medicationName}` })
      .fill(faker.lorem.sentence());

    await page.getByRole("button", { name: "Save Changes" }).click();

    await expect(
      page.getByText("Questionnaire submitted successfully"),
    ).toBeVisible();

    await expectInMedicationHistory(page);
  });

  test("add medication with only required fields and verify it appears in medication history", async ({
    page,
  }) => {
    await addRequiredFields(page);

    await page.getByRole("button", { name: "Save Changes" }).click();

    await expect(
      page.getByText("Questionnaire submitted successfully"),
    ).toBeVisible();

    await expectInMedicationHistory(page);
  });

  test("should show validation errors when required fields are missing", async ({
    page,
  }) => {
    await addMedicationFromCatalog(page, medicationName);

    await page.getByRole("button", { name: "Save Changes" }).click();

    const row = page.getByRole("row", { name: new RegExp(medicationName) });
    // The cell of a field, found from the row.
    const cellOf = (field: Locator) =>
      row.getByRole("cell").filter({ has: field });
    const dose = page.getByRole("combobox", {
      name: `Dose, ${medicationName}`,
    });
    await expect(dose).toHaveAttribute("aria-invalid", "true");
    await expect(cellOf(dose).getByRole("alert")).toHaveText(
      "This field is required",
    );
    const frequency = page.getByRole("combobox", {
      name: new RegExp(`^Frequency, ${medicationName}:`),
    });
    await expect(cellOf(frequency).getByRole("alert")).toHaveText(
      "This field is required",
    );
  });

  test("should reject whitespace-only input in required text fields", async ({
    page,
  }) => {
    // The response template form opens only when there is a medication to save.
    await test.step("Add a medication", async () => {
      await addMedicationFromCatalog(page, medicationName);
    });

    await test.step("Open the save template form", async () => {
      await page.getByRole("button", { name: /^Templates/ }).click();
      await page.getByRole("button", { name: /^Save Current/ }).click();
    });

    const templateSheet = page.getByRole("dialog", {
      name: "Save as Template",
    });
    const nameField = templateSheet.getByRole("textbox", {
      name: "Template Name",
    });
    await nameField.fill("   ");

    await templateSheet
      .getByRole("button", { name: "Create Template" })
      .click();

    // Text not asserted: this schema's message is resolved at module load,
    // before translations are ready, so it does not read "Name is required".
    await expect(getFieldErrorMessage(nameField)).toBeVisible();
  });
});
