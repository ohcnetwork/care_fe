import { faker } from "@faker-js/faker";
import { expect, test } from "@playwright/test";
import {
  CLINICAL_VALUE_SETS,
  listAllergies,
  nthValueSetCoding,
  nthValueSetDisplay,
  seedAllergy,
} from "tests/helper/clinicalRecords";
import {
  chooseOption,
  chooseRowAction,
  clinicalPanel,
  closePopup,
  codeSearch,
  encounterPath,
  formRow,
  historyTab,
  openForm,
  openRowMenu,
  panelItem,
  pickCode,
  rowActions,
  rowSelect,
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

test.use({ storageState: "tests/.auth/user.json" });

// Allergy form row cells: category, substance, criticality, status
// (verification), occurrence, actions.
const CRITICALITY = 2;
const STATUS = 3;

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

  test("records an allergy with default values, a note and an inactive clinical status", async ({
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
      await expect(codeSearch(page, "allergy")).toHaveText("Add Allergy");
    });

    await test.step("A new row is a low criticality, confirmed medication allergy", async () => {
      await pickCode(page, "allergy", allergen);
      await expect(
        row
          .getByRole("combobox", { name: "Select a category" })
          .getByRole("img", { name: "Medication allergy" }),
      ).toBeVisible();
      await expect(rowSelect(row, CRITICALITY)).toHaveText("Low");
      await expect(rowSelect(row, STATUS)).toHaveText("Confirmed");
      await expect(codeSearch(page, "allergy")).toHaveText(
        "Add another Allergy",
      );

      // A record that was never saved cannot be marked entered in error.
      await rowSelect(row, STATUS).click();
      await expect(
        page.getByRole("option", { name: "Refuted", exact: true }),
      ).toBeVisible();
      await expect(
        page.getByRole("option", { name: "Entered in Error" }),
      ).toHaveCount(0);
      await closePopup(page);
    });

    await test.step("Mark it inactive; the menu then offers the other statuses", async () => {
      await openRowMenu(page, row);
      await expect(
        page.getByRole("menuitem", { name: "Mark Active" }),
      ).toHaveCount(0);
      await page.getByRole("menuitem", { name: "Mark Inactive" }).click();

      await openRowMenu(page, row);
      await expect(
        page.getByRole("menuitem", { name: "Mark Active" }),
      ).toBeVisible();
      await expect(
        page.getByRole("menuitem", { name: "Mark Resolved" }),
      ).toBeVisible();
      await expect(
        page.getByRole("menuitem", { name: "Mark Inactive" }),
      ).toHaveCount(0);
      await closePopup(page);
    });

    await test.step("Add a note", async () => {
      await chooseRowAction(page, row, "Add notes");
      await page
        .getByRole("textbox", { name: "Enter additional notes" })
        .fill(note);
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
      await expect(rowSelect(row, CRITICALITY)).toHaveText("Low");
      await expect(
        page.getByRole("textbox", { name: "Enter additional notes" }),
      ).toHaveValue(note);
    });

    await test.step("Save; the Allergies panel lists the allergy", async () => {
      await submitAndExpectSuccess(page);
      await expect(page).toHaveURL(updatesUrl(encounterId));
      const panel = clinicalPanel(page, "Allergies");
      const item = panelItem(panel, allergen);
      await expect(item.getByText("Medication", { exact: true })).toBeVisible();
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
        category: "medication",
        criticality: "low",
        verification_status: "confirmed",
        clinical_status: "inactive",
        note,
      });
    });
  });

  test("removes an unsaved allergy row and refuses an empty save", async ({
    page,
  }) => {
    const allergen = await nthValueSetDisplay(CLINICAL_VALUE_SETS.allergy, 0);
    const row = formRow(page, allergen);
    await openForm(page, "allergy", { facilityId, patientId, encounterId });

    await test.step("Remove Allergy drops a row that was never saved", async () => {
      await pickCode(page, "allergy", allergen);
      await expect(row).toBeVisible();
      await chooseRowAction(page, row, "Remove Allergy");
      await expect(row).toHaveCount(0);
      await expect(codeSearch(page, "allergy")).toHaveText("Add Allergy");
    });

    await test.step("Saving with no allergy is refused before any request", async () => {
      const writes: string[] = [];
      page.on("request", (request) => {
        if (request.method() === "POST") writes.push(request.url());
      });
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

    await test.step("The saved row is prefilled; its category is locked", async () => {
      await expect(
        row.getByRole("combobox", { name: "Select a category" }),
      ).toBeDisabled();
      await expect(rowSelect(row, CRITICALITY)).toHaveText("Low");
      await expect(rowSelect(row, STATUS)).toHaveText("Confirmed");
      await expect(
        page.getByRole("textbox", { name: "Enter additional notes" }),
      ).toHaveValue(oldNote);
    });

    await test.step("Change criticality, status, clinical status and note", async () => {
      await chooseOption(page, rowSelect(row, CRITICALITY), "High");
      await chooseOption(page, rowSelect(row, STATUS), "Presumed");
      await chooseRowAction(page, row, "Mark Resolved");
      await page
        .getByRole("textbox", { name: "Enter additional notes" })
        .fill(newNote);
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

    await test.step("Remove Allergy marks the saved row Entered in Error", async () => {
      await openFromPanel();
      await chooseRowAction(page, removedRow, "Remove Allergy");
      // A saved allergy stays in the form, marked rather than dropped.
      await expect(rowSelect(removedRow, STATUS)).toHaveText(
        "Entered in Error",
      );
      await openRowMenu(page, removedRow);
      await expect(
        page.getByRole("menuitem", { name: "Already marked as error" }),
      ).toBeDisabled();
      await closePopup(page);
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
      await expect(rowSelect(removedRow, STATUS)).toHaveText(
        "Entered in Error",
      );
      await expect(rowSelect(removedRow, CRITICALITY)).toBeDisabled();
      await expect(rowSelect(removedRow, STATUS)).toBeDisabled();
      await expect(rowActions(removedRow)).toBeDisabled();
      await expect(rowSelect(keptRow, CRITICALITY)).toBeEnabled();
      await expect(rowSelect(keptRow, STATUS)).toBeEnabled();
    });

    await test.step("Marking the last allergy hides the panel", async () => {
      await chooseRowAction(page, keptRow, "Remove Allergy");
      await expect(rowSelect(keptRow, STATUS)).toHaveText("Entered in Error");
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
    // The card header holds the allergen, the summary line and, once the
    // card is open, the red remove button (it has no accessible name).
    const header = page
      .locator('[data-slot="collapsible-trigger"]')
      .filter({ has: page.getByTitle(code.display, { exact: true }) });

    await test.step("Open the allergy's card", async () => {
      await openForm(page, "allergy", { facilityId, patientId, encounterId });
      await expect(header).toContainText("Medication · Low · Confirmed");
      await header.getByTitle(code.display, { exact: true }).click();
      await expect(header).not.toContainText("Medication · Low");
    });

    await test.step("The minus button marks it Entered in Error; save", async () => {
      await header.getByRole("button").first().click();
      await header.getByTitle(code.display, { exact: true }).click();
      await expect(header).toContainText("Medication · Low · Entered in Error");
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
});
