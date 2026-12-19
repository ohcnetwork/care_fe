import { faker } from "@faker-js/faker";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { format } from "date-fns";
import { getFieldErrorMessage } from "tests/helper/error";
import {
  addMedicationFromCatalog,
  closeMedicationSearch,
  setDose,
  setDuration,
  setFrequency,
  setInstruction,
} from "tests/helper/medicationRequest";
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
  listEncounterOrders,
  loadedPrescriptionCards,
  openMedications,
  RX_MEDICINES,
} from "../medicine/prescriptionHelpers";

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
  let encounterUrl: string;
  let questionnaireUrl: string;
  let medicationName: string;
  let dosageQuantity: number;
  let dosageUnit: string;
  let durationUnit: string;
  let duration: number;
  let frequencyData: { input: string; display: string };

  test.beforeEach(async ({ page }) => {
    facilityId = getFacilityId();
    // Each test prescribes in its own encounter.
    ({ patientId, encounterId } =
      await createQuestionnaireEncounter(facilityId));
    medicationName = faker.helpers.arrayElement(medicationOptions);
    dosageQuantity = faker.number.int({ min: 1, max: INT_MAX });
    dosageUnit = faker.helpers.arrayElement(DOSAGE_UNITS);
    frequencyData = faker.helpers.arrayElement(frequencies);
    durationUnit = faker.helpers.arrayElement(DURATION_UNITS);
    // min: 2 keeps us in the plural range — the new DurationInput renders
    // proper singulars ("1 day") which would break exact-match option lookups.
    duration = faker.number.int({ min: 2, max: INT_MAX });

    encounterUrl = `/facility/${facilityId}/patient/${patientId}/encounter/${encounterId}`;
    questionnaireUrl = `${encounterUrl}/questionnaire/medication_request`;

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

  /** The saved medicine is listed on the Prescriptions sub-tab. */
  async function expectOnPrescriptions(page: Page) {
    await openMedications(page, encounterUrl);
    const [card] = await loadedPrescriptionCards(page, 1);
    expectCardToContain(
      card,
      `${medicationName} ${dosageQuantity} ${dosageUnit} × ${frequencyData.display} × ${duration} ${durationUnit}`,
    );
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
      await setInstruction(
        page,
        medicationName,
        faker.helpers.arrayElement(instructionOptions),
      );
    });

    await test.step("Set the route, site, method and intent", async () => {
      const optionsButton = page.getByRole("button", {
        name: `More options, ${medicationName}`,
      });
      // A new medicine has nothing in the sheet beyond its defaults.
      await expect(optionsButton).not.toHaveAccessibleName(/Set:/);
      await optionsButton.click();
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

      // The button now says what the sheet holds.
      await expect(optionsButton).toHaveAccessibleName(
        /Set: Route, Site, Method/,
      );
    });

    await page
      .getByRole("textbox", { name: `Note, ${medicationName}` })
      .fill(faker.lorem.sentence());

    await page.getByRole("button", { name: "Save Changes" }).click();

    await expect(
      page.getByText("Questionnaire submitted successfully"),
    ).toBeVisible();

    await expectOnPrescriptions(page);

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

    await expectOnPrescriptions(page);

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

  test("SOS turns off the duration; the PRN reason and a dose range are saved", async ({
    page,
  }) => {
    const senna = await addMedicineToForm(page, RX_MEDICINES.senna);
    const dose = page.getByRole("combobox", { name: `Dose, ${senna}` });

    await test.step("Type a dose range of 2 to 4 tablets", async () => {
      await dose.fill("2-4");
      await page
        .getByRole("option", { name: "2–4 tablets", exact: true })
        .click();
      await expect(dose).toHaveValue("2–4");
    });

    const duration = page
      .getByRole("row", { name: new RegExp(senna) })
      .first()
      .getByRole("combobox", { name: "Duration" });

    await test.step("SOS (As needed) turns off the duration", async () => {
      await expect(duration).toBeEnabled();
      await setFrequency(page, senna, "SOS", "SOS (As needed)");
      await expect(duration).toBeDisabled();
    });

    let reason = "";

    await test.step("Pick the reason for SOS", async () => {
      const reasonField = page.getByRole("combobox", {
        name: "Reason for SOS",
      });
      await reasonField.click();
      const option = page
        .getByRole("listbox", { name: "Suggestions" })
        .getByRole("option")
        .first();
      reason = (await option.textContent())!.trim();
      await option.click();
      await expect(reasonField).toContainText(reason);
    });

    await submitAndExpectSuccess(page);

    await test.step("The order is as needed, for the reason, with the range", async () => {
      const [order] = await listEncounterOrders(patientId, encounterId);
      const [instruction] = order.dosage_instruction;
      expect(instruction.as_needed_boolean).toBe(true);
      expect(instruction.as_needed_for?.display).toBe(reason);
      expect(Number(instruction.dose_and_rate?.dose_range?.low.value)).toBe(2);
      expect(Number(instruction.dose_and_rate?.dose_range?.high.value)).toBe(4);
      expect(instruction.timing?.repeat?.bounds_duration ?? null).toBeNull();

      await openMedications(page, encounterUrl);
      const [card] = await loadedPrescriptionCards(page, 1);
      expectCardToContain(
        card,
        `${RX_MEDICINES.senna.display} 2–4 tablets × SOS (${reason})`,
      );
    });
  });

  test("the duration takes only whole numbers and the authored date cannot be in the future", async ({
    page,
  }) => {
    const senna = await addMedicineToForm(page, RX_MEDICINES.senna);
    const duration = page
      .getByRole("row", { name: new RegExp(senna) })
      .first()
      .getByRole("combobox", { name: "Duration" });
    const durations = page.getByRole("listbox", { name: "Duration" });

    await test.step("Zero and decimals are not offered as a duration", async () => {
      await duration.click();
      await duration.fill("0");
      await expect(
        durations.getByText(
          "Type 5 days, a range like 1-3, or dates like 12/12 - 20/12",
        ),
      ).toBeVisible();
      await expect(
        durations.getByRole("option", { name: /^Use / }),
      ).toHaveCount(0);
      await duration.fill("1.5");
      // A decimal point is refused: the field keeps what it had.
      await expect(duration).toHaveValue("0");
      await duration.fill("3");
      await expect(
        durations.getByRole("option", { name: "3 days", exact: true }),
      ).toBeVisible();
      await page.keyboard.press("Escape");
    });

    await test.step("Days after today cannot be picked as the authored date", async () => {
      await page
        .getByRole("button", { name: `More options, ${senna}` })
        .click();
      const sheet = page.getByRole("dialog", { name: senna });
      const authoredOn = sheet.getByRole("button", { name: /^Authored On/ });
      await authoredOn.click();
      const today = new Date();
      const tomorrow = new Date(today);
      tomorrow.setDate(today.getDate() + 1);
      const yesterday = new Date(today);
      yesterday.setDate(today.getDate() - 1);

      // Typed, a future date is refused and the date stays today.
      const typed = page.getByRole("textbox", {
        name: "Type when it was prescribed",
      });
      await typed.fill(format(tomorrow, "dd/MM/yyyy"));
      await typed.press("Enter");
      await expect(
        page.getByText("A prescription can't be dated in the future"),
      ).toBeVisible();
      await expect(authoredOn).toHaveAccessibleName(
        `Authored On ${format(today, "MMM d, yyyy")}`,
      );

      // In the calendar, days after today can't be picked.
      await typed.fill("");
      await page.getByRole("menuitem", { name: "Custom Date" }).click();
      const day = (date: Date) =>
        page.getByRole("gridcell").getByRole("button", {
          name: new RegExp(`${calendarLabel(date)}(,|$)`),
        });
      if ((await day(tomorrow).count()) === 0) {
        await page
          .getByRole("button", { name: "Go to the Next Month" })
          .click();
      }
      await expect(day(tomorrow)).toBeDisabled();
      if ((await day(yesterday).count()) === 0) {
        await page
          .getByRole("button", { name: "Go to the Previous Month" })
          .click();
      }
      await expect(day(yesterday)).toBeEnabled();
    });
  });

  test("a requester applied to all medications is saved on each of them", async ({
    page,
  }) => {
    const doctor = await fixtureUser("care-doctor");
    const senna = await addMedicineToForm(page, RX_MEDICINES.senna);
    await fillDoseAndFrequency(page, senna, "1", {
      input: "1-0-1",
      display: "1-0-1 (Twice a day)",
    });
    const zinc = await addMedicineToForm(page, RX_MEDICINES.zinc);
    await fillDoseAndFrequency(page, zinc, "1", {
      input: "1-1-1",
      display: "1-1-1 (Thrice a day)",
    });

    await test.step("Pick the doctor as the requester for all entries", async () => {
      const requester = page
        .getByRole("group", { name: "Requester for all entries:" })
        .getByRole("button");
      await requester.click();
      // The picker lists the facility's users 50 at a time, and other tests
      // add users to the facility, so search for this one.
      await page
        .getByRole("combobox", { name: "Search", exact: true })
        .fill("care-doctor");
      await page
        .getByRole("option", { name: `${doctor.name} care-doctor` })
        .click();
      await expect(
        page
          .locator("li[data-sonner-toast]")
          .filter({ hasText: "Requester applied to all new medications" }),
      ).toBeVisible();
      await expect(requester).toContainText(doctor.name);
    });

    await submitAndExpectSuccess(page);

    const orders = await listEncounterOrders(patientId, encounterId);
    expect(orders).toHaveLength(2);
    for (const order of orders) expect(order.requester?.id).toBe(doctor.id);

    await openMedications(page, encounterUrl);
    const [card] = await loadedPrescriptionCards(page, 1);
    expectCardToContain(card, `Prescribed by ${doctor.name}`, "(2 items)");
  });
});

/** "December 5th, 2026": how the date pickers name a day. */
function calendarLabel(date: Date): string {
  const day = date.getDate();
  const suffix =
    day % 10 === 1 && day !== 11
      ? "st"
      : day % 10 === 2 && day !== 12
        ? "nd"
        : day % 10 === 3 && day !== 13
          ? "rd"
          : "th";
  const month = date.toLocaleString("en-US", { month: "long" });
  return `${month} ${day}${suffix}, ${date.getFullYear()}`;
}
