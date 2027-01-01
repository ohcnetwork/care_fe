import { faker } from "@faker-js/faker";
import {
  CLINICAL_VALUE_SETS,
  listAllergies,
  nthValueSetCoding,
  nthValueSetDisplay,
  seedAllergy,
} from "tests/helper/clinicalRecords";
import {
  chooseNewAllergyCategory,
  chooseOption,
  chooseRowAction,
  clinicalPanel,
  closePopup,
  codeSearch,
  encounterPath,
  formRow,
  historyTab,
  openForm,
  panelItem,
  pickAllergySubstance,
  rowActions,
  updatesUrl,
  visibleText,
  waitForFormRows,
} from "tests/helper/clinicalRecordsUi";
import {
  createTestEncounter,
  setEncounterStatus,
} from "tests/helper/encounter";
import {
  createQuestionnaireEncounter,
  submitAndExpectSuccess,
  submitForm,
} from "tests/helper/questionnaire";
import { questionBlock } from "tests/helper/questionnaireV2";
import { expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";
import { expect, type Locator, type Page, test } from "tests/test";

test.use({ storageState: "tests/.auth/user.json" });

/** A row's field, named "<column> <value>" (e.g. "Status Active"). */
const field = (row: Locator, column: string) =>
  row.getByRole("combobox", { name: new RegExp(`^${column}\\b`) });

/** The active row's note field. */
const noteField = (page: Page, name: string) =>
  page.getByRole("textbox", { name: `Note for ${name}` });

test.describe("Allergy in Encounter", () => {
  let facilityId: string;
  let patientId: string;
  let encounterId: string;

  test.beforeEach(async () => {
    facilityId = getFacilityId();
    // Allergies are patient-wide, so every test gets its own patient.
    ({ patientId, encounterId } =
      await createQuestionnaireEncounter(facilityId));
  });

  test("records an allergy with a chosen category, a note and an inactive status", async ({
    page,
  }) => {
    const allergen = await nthValueSetDisplay(CLINICAL_VALUE_SETS.allergy, 0);
    const note = faker.lorem.sentence();
    const row = formRow(page, allergen);

    await test.step("Open the form from the Add Allergy quick action", async () => {
      await page.goto(
        `${encounterPath(facilityId, patientId, encounterId)}/updates`,
      );
      const rows = waitForFormRows(page, "allergy", patientId, encounterId);
      await page
        .getByRole("region", { name: "Quick Actions" })
        .getByRole("link", { name: "Add Allergy", exact: true })
        .click();
      await rows;
      await expect(
        page.getByRole("heading", { name: "Allergy Intolerance", level: 2 }),
      ).toBeVisible();
      await expect(
        page.getByPlaceholder("Add Allergy", { exact: true }),
      ).toBeVisible();
    });

    await test.step("Picking a substance adds it and opens its category list", async () => {
      await pickAllergySubstance(page, allergen);
      await expect(row).toBeVisible();
      // No category is assumed: the row asks for one.
      await expect(field(row, "Category")).toHaveText("Choose category");
      await chooseNewAllergyCategory(page, "Food");
      await expect(field(row, "Category")).toHaveText("Food");
      await expect(field(row, "Criticality")).toHaveText("Low");
      await expect(field(row, "Verification")).toHaveText("Confirmed");
      await expect(field(row, "Status")).toHaveText("Active");
      await expect(page.getByPlaceholder("Add another Allergy")).toBeFocused();

      // A record that was never saved cannot be marked entered in error.
      await field(row, "Verification").click();
      await expect(
        page.getByRole("option", { name: "Refuted", exact: true }),
      ).toBeVisible();
      await expect(
        page.getByRole("option", { name: "Entered in Error" }),
      ).toHaveCount(0);
      await closePopup(page);
    });

    await test.step("Mark it inactive and add a note on the active row", async () => {
      await chooseOption(page, field(row, "Status"), "Inactive");
      await noteField(page, allergen).fill(note);
    });

    await test.step("Cancel asks before discarding; keep editing", async () => {
      await page.getByRole("button", { name: "Cancel", exact: true }).click();
      const dialog = page.getByRole("alertdialog", {
        name: "Close and discard draft",
      });
      await expect(dialog).toContainText(
        "This will clear the draft and unsaved changes for all forms in this session.",
      );
      await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
      await expect(dialog).toHaveCount(0);
      await expect(field(row, "Criticality")).toHaveText("Low");
      // Away from the row, its note shows as text.
      await expect(
        page.getByRole("button", { name: new RegExp(`Note: ${note}`) }),
      ).toBeVisible();
    });

    await test.step("Save; the Allergies panel lists the allergy", async () => {
      await submitAndExpectSuccess(page);
      await expect(page).toHaveURL(updatesUrl(encounterId));
      const panel = clinicalPanel(page, "Allergies");
      const item = panelItem(panel, allergen);
      await expect(item.getByText("Food", { exact: true })).toBeVisible();
      await expect(
        item.getByText("Low criticality", { exact: true }),
      ).toBeVisible();
      await expect(item.getByText("Inactive", { exact: true })).toBeVisible();
      await expect(
        panel.getByText("1 recorded", { exact: true }),
      ).toBeVisible();
    });

    await test.step("The saved record has the chosen values", async () => {
      const allergies = await listAllergies(patientId);
      expect(allergies).toHaveLength(1);
      expect(allergies[0]).toMatchObject({
        encounter: encounterId,
        category: "food",
        criticality: "low",
        verification_status: "confirmed",
        clinical_status: "inactive",
        note,
      });
    });
  });

  test("refuses a save without a category, removes unsaved rows and refuses an empty save", async ({
    page,
  }) => {
    const allergen = await nthValueSetDisplay(CLINICAL_VALUE_SETS.allergy, 0);
    const row = formRow(page, allergen);
    await openForm(page, "allergy", { facilityId, patientId, encounterId });

    const writes: string[] = [];
    page.on("request", (request) => {
      if (request.method() === "POST") writes.push(request.url());
    });

    await test.step("A row left without a category is flagged on save", async () => {
      await pickAllergySubstance(page, allergen);
      await expect(page.getByRole("listbox")).toBeVisible();
      await closePopup(page);
      await submitForm(page);
      await expectToast(page, "Validation failed");
      await expect(field(row, "Category")).toHaveAttribute(
        "aria-invalid",
        "true",
      );
      await expect(
        page.getByText("Choose a category for this allergy"),
      ).toBeVisible();
      expect(writes).toEqual([]);
    });

    await test.step("Remove Allergy drops a row that was never saved", async () => {
      await chooseRowAction(page, row, "Remove Allergy");
      await expect(row).toHaveCount(0);
      await expect(codeSearch(page, "allergy")).toBeVisible();
    });

    await test.step("Saving with no allergy is refused before any request", async () => {
      await submitForm(page);
      await expectToast(page, "Validation failed");
      await expect(
        questionBlock(page, "Allergy Intolerance").getByText(
          "This field is required",
        ),
      ).toBeVisible();
      expect(writes).toEqual([]);
      expect(await listAllergies(patientId)).toEqual([]);
    });
  });

  test("updates a saved allergy from the panel Edit pencil and re-links it to this encounter", async ({
    page,
  }) => {
    const code = await nthValueSetCoding(CLINICAL_VALUE_SETS.allergy, 0);
    const oldNote = faker.lorem.sentence();
    const newNote = faker.lorem.sentence();
    const row = formRow(page, code.display);
    const firstEncounterId = encounterId;
    let secondEncounterId = "";

    await test.step("Record the allergy on an earlier, closed encounter", async () => {
      await seedAllergy(patientId, firstEncounterId, { code, note: oldNote });
      await setEncounterStatus(firstEncounterId, "completed");
      secondEncounterId = await createTestEncounter(facilityId, patientId);
    });

    await test.step("Open it from the Allergies panel's Edit pencil", async () => {
      await page.goto(
        `${encounterPath(facilityId, patientId, secondEncounterId)}/updates`,
      );
      const panel = clinicalPanel(page, "Allergies");
      await expect(panelItem(panel, code.display)).toBeVisible();
      const rows = waitForFormRows(
        page,
        "allergy",
        patientId,
        secondEncounterId,
      );
      await panel.getByRole("link", { name: "Edit", exact: true }).click();
      await rows;
      await expect(
        page.getByRole("heading", { name: "Allergy Intolerance", level: 2 }),
      ).toBeVisible();
    });

    await test.step("The saved row is prefilled; its category is locked text", async () => {
      await expect(field(row, "Category")).toHaveCount(0);
      await expect(row).toContainText("Medication");
      await expect(field(row, "Criticality")).toHaveText("Low");
      await expect(field(row, "Verification")).toHaveText("Confirmed");
      // The note shows as text; clicking it opens the field.
      await page
        .getByRole("button", { name: new RegExp(`Note: ${oldNote}`) })
        .click();
      await expect(noteField(page, code.display)).toHaveValue(oldNote);
    });

    await test.step("Change criticality, verification, status and note", async () => {
      await noteField(page, code.display).fill(newNote);
      await chooseOption(page, field(row, "Criticality"), "High");
      await chooseOption(page, field(row, "Verification"), "Presumed");
      await chooseOption(page, field(row, "Status"), "Resolved");
      await submitAndExpectSuccess(page);
      await expect(page).toHaveURL(updatesUrl(secondEncounterId));
    });

    await test.step("The panel shows the new values", async () => {
      const item = panelItem(clinicalPanel(page, "Allergies"), code.display);
      await expect(
        item.getByText("High criticality", { exact: true }),
      ).toBeVisible();
      await expect(item.getByText("Presumed", { exact: true })).toBeVisible();
      await expect(item.getByText("Resolved", { exact: true })).toBeVisible();
    });

    await test.step("The record now belongs to this encounter", async () => {
      const allergies = await listAllergies(patientId);
      expect(allergies).toHaveLength(1);
      expect(allergies[0]).toMatchObject({
        encounter: secondEncounterId,
        criticality: "high",
        verification_status: "presumed",
        clinical_status: "resolved",
        note: newNote,
      });
    });

    await test.step("Go to Encounter on the Allergies history tab opens this encounter", async () => {
      await clinicalPanel(page, "Allergies")
        .getByRole("link", { name: "View History" })
        .click();
      const tab = historyTab(page, "Allergies");
      await expect(visibleText(tab, code.display)).toBeVisible();
      await tab.getByRole("button", { name: "More Actions, Has Note" }).click();
      await page.getByRole("menuitem", { name: "Go to Encounter" }).click();
      await expect(page).toHaveURL(updatesUrl(secondEncounterId));
      await expect(
        panelItem(clinicalPanel(page, "Allergies"), code.display),
      ).toBeVisible();
    });
  });

  test("marks a saved allergy entered in error and drops it from every list", async ({
    page,
  }) => {
    const removed = await nthValueSetCoding(CLINICAL_VALUE_SETS.allergy, 0);
    const kept = await nthValueSetCoding(CLINICAL_VALUE_SETS.allergy, 1);
    const removedRow = formRow(page, removed.display);
    const keptRow = formRow(page, kept.display);
    const panel = clinicalPanel(page, "Allergies");

    const openFromPanel = async () => {
      const rows = waitForFormRows(page, "allergy", patientId, encounterId);
      await panel.getByRole("link", { name: "Edit", exact: true }).click();
      await rows;
      await expect(removedRow).toBeVisible();
    };

    await test.step("Seed two allergies; the panel lists both", async () => {
      await seedAllergy(patientId, encounterId, { code: removed });
      await seedAllergy(patientId, encounterId, { code: kept });
      await page.goto(
        `${encounterPath(facilityId, patientId, encounterId)}/updates`,
      );
      await expect(panelItem(panel, removed.display)).toBeVisible();
      await expect(panelItem(panel, kept.display)).toBeVisible();
      await expect(
        panel.getByText("2 recorded", { exact: true }),
      ).toBeVisible();
    });

    await test.step("Mark the saved row Entered in Error", async () => {
      await openFromPanel();
      await chooseRowAction(page, removedRow, "Mark as entered in error");
      // A saved allergy stays in the form, marked rather than dropped.
      await expect(field(removedRow, "Verification")).toHaveText(
        "Entered in Error",
      );
      await expect(rowActions(removedRow)).toBeDisabled();
      await submitAndExpectSuccess(page);
      await expect(page).toHaveURL(updatesUrl(encounterId));
    });

    await test.step("The panel lists only the other allergy", async () => {
      await expect(panelItem(panel, kept.display)).toBeVisible();
      await expect(panelItem(panel, removed.display)).toHaveCount(0);
      await expect(
        panel.getByText("1 recorded", { exact: true }),
      ).toBeVisible();
    });

    await test.step("The Allergies history tab leaves it out", async () => {
      await panel.getByRole("link", { name: "View History" }).click();
      const tab = historyTab(page, "Allergies");
      await expect(visibleText(tab, kept.display)).toBeVisible();
      await expect(tab.getByText(removed.display, { exact: true })).toHaveCount(
        0,
      );
      await page.getByRole("button", { name: "Back to Encounter" }).click();
      await expect(page).toHaveURL(updatesUrl(encounterId));
    });

    await test.step("The reopened form keeps the row, locked", async () => {
      await openFromPanel();
      await expect(field(removedRow, "Verification")).toHaveText(
        "Entered in Error",
      );
      await expect(field(removedRow, "Criticality")).toBeDisabled();
      await expect(field(removedRow, "Verification")).toBeDisabled();
      await expect(rowActions(removedRow)).toBeDisabled();
      await expect(field(keptRow, "Criticality")).toBeEnabled();
      await expect(field(keptRow, "Verification")).toBeEnabled();
    });

    await test.step("Marking the last allergy hides the panel", async () => {
      await chooseRowAction(page, keptRow, "Mark as entered in error");
      await expect(field(keptRow, "Verification")).toHaveText(
        "Entered in Error",
      );
      await submitAndExpectSuccess(page);
      await expect(page).toHaveURL(updatesUrl(encounterId));
      await expect(
        page.getByRole("region", { name: "Quick Actions" }),
      ).toBeVisible();
      await expect(panel).toHaveCount(0);
      const allergies = await listAllergies(patientId);
      expect(allergies.map((item) => item.verification_status)).toEqual([
        "entered_in_error",
        "entered_in_error",
      ]);
    });
  });

  test("marks an allergy entered in error from the small-screen card", async ({
    page,
  }) => {
    const code = await nthValueSetCoding(CLINICAL_VALUE_SETS.allergy, 0);
    await seedAllergy(patientId, encounterId, { code });
    await page.setViewportSize({ width: 375, height: 812 });
    const row = page
      .getByRole("list", { name: "Allergies" })
      .getByRole("button")
      .filter({ hasText: code.display });
    const card = page.getByRole("dialog");

    await test.step("Open the allergy's card", async () => {
      await openForm(page, "allergy", { facilityId, patientId, encounterId });
      await expect(row).toContainText("Medication");
      await expect(row).toContainText("Low · Confirmed");
      await row.click();
      await expect(
        card.getByRole("heading", { name: code.display }),
      ).toBeVisible();
      // A saved category is text, not a choice.
      await expect(
        card.getByRole("radiogroup", { name: "Category" }),
      ).toHaveCount(0);
    });

    await test.step("The actions menu marks it Entered in Error; close the card and save", async () => {
      await card.getByRole("button", { name: "More Actions" }).click();
      await page
        .getByRole("menuitem", { name: "Mark as entered in error" })
        .click();
      await card.getByRole("button", { name: "Done", exact: true }).click();
      await expect(row).toContainText("Entered in Error");
      await submitAndExpectSuccess(page);
    });

    await test.step("The record is kept as entered in error", async () => {
      await expect
        .poll(async () =>
          (await listAllergies(patientId)).map(
            (item) => item.verification_status,
          ),
        )
        .toEqual(["entered_in_error"]);
    });
  });

  test("adds an allergy from the small-screen card with a one-tap category", async ({
    page,
  }) => {
    const allergen = await nthValueSetDisplay(CLINICAL_VALUE_SETS.allergy, 0);
    await page.setViewportSize({ width: 375, height: 812 });
    await openForm(page, "allergy", { facilityId, patientId, encounterId });

    await page.getByRole("combobox", { name: "Add Allergy" }).click();
    await pickAllergySubstance(page, allergen);
    const card = page.getByRole("dialog");
    await expect(card.getByRole("heading", { name: allergen })).toBeVisible();
    const categories = card.getByRole("radiogroup", { name: "Category" });
    await expect(categories.getByRole("radio", { checked: true })).toHaveCount(
      0,
    );
    await categories.getByText("Environment", { exact: true }).click();
    await card.getByRole("button", { name: "Done", exact: true }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(
      page.getByRole("list", { name: "Allergies" }).getByRole("listitem"),
    ).toContainText("Environment");

    await submitAndExpectSuccess(page);
    await expect
      .poll(async () =>
        (await listAllergies(patientId)).map((item) => item.category),
      )
      .toEqual(["environment"]);
  });
});
