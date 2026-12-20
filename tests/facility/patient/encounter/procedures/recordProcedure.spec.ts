import { faker } from "@faker-js/faker";
import { expect, type Page, test } from "@playwright/test";
import { format, parse } from "date-fns";
import {
  encounterAction,
  openEncounterActions,
} from "tests/facility/patient/encounter/encounterLifecycle";
import { nthValueSetCoding } from "tests/helper/clinicalRecords";
import {
  chooseOption,
  chooseRowAction,
  expectFutureDaysBlocked,
  expectSubmitRefused,
  visibleText,
} from "tests/helper/clinicalRecordsUi";
import { listProcedures, seedProcedures } from "tests/helper/procedure";
import {
  createQuestionnaireEncounter,
  pickToday,
  submitAndExpectSuccess,
  submitForm,
} from "tests/helper/questionnaire";
import { questionBlock } from "tests/helper/questionnaireV2";
import {
  expectAndDismissToast,
  expectToast,
  valueSetColumn,
} from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

import {
  dateCell,
  detailsRow,
  expectBackOnOverview,
  expectProcedureForm,
  expectSelectOptions,
  expectTableHeader,
  listedNames,
  openHistoryFromPanel,
  openOverview,
  openProcedureForm,
  outcomeSelect,
  pastProcedures,
  pickProcedure,
  PROCEDURE_CODES,
  PROCEDURE_STATUS_REASONS,
  procedureFormRow,
  procedurePanel,
  procedureRow,
  procedureSearch,
  statusReasonField,
  statusSelect,
  waitForPanelList,
  waitForProcedureRows,
  WIDE_VIEWPORT,
} from "./procedureUi";

const DUPLICATE_WARNING =
  "This procedure is already listed. It will be recorded again as a separate procedure.";

/** Opens the form from the Procedures quick action on the Overview. */
async function openFromQuickAction(
  page: Page,
  patientId: string,
  encounterId: string,
) {
  const rows = waitForProcedureRows(page, patientId, encounterId);
  await page
    .getByRole("region", { name: "Quick Actions" })
    .getByRole("link", { name: "Add Procedure", exact: true })
    .click();
  await rows;
  await expectProcedureForm(page, encounterId);
}

/** Picks a status reason in a row's details. */
async function pickStatusReason(
  page: Page,
  details: ReturnType<typeof detailsRow>,
  reason: string,
) {
  const field = statusReasonField(details);
  await field.click();
  await page.getByPlaceholder("Select Status Reason").fill(reason);
  await valueSetColumn(page.locator("body"), "search")
    .getByRole("option", { name: reason, exact: true })
    .click();
  await expect(field).toHaveText(reason);
}

/** Records the POST requests the page sends from now on. */
function trackWrites(page: Page) {
  const writes: string[] = [];
  page.on("request", (request) => {
    if (request.method() === "POST") writes.push(request.url());
  });
  return writes;
}

test.describe("Record a procedure", () => {
  test.use({ storageState: "tests/.auth/user.json", viewport: WIDE_VIEWPORT });

  let facilityId: string;
  let patientId: string;
  let encounterId: string;

  test.beforeEach(async () => {
    facilityId = getFacilityId();
    ({ patientId, encounterId } =
      await createQuestionnaireEncounter(facilityId));
  });

  test("records from the Procedures quick action and shows it in the panel and Past Procedures", async ({
    page,
  }) => {
    const { display: name } = await nthValueSetCoding(PROCEDURE_CODES, 0);
    const note = faker.lorem.sentence();
    const row = procedureFormRow(page, name);
    let performed = "";

    await test.step("The Overview has no Procedures panel yet", async () => {
      const listed = waitForPanelList(page, patientId, encounterId);
      await openOverview(page, { facilityId, patientId, encounterId });
      expect(await listed).toBe(0);
      await expect(procedurePanel(page)).toHaveCount(0);
    });

    await test.step("The Procedures quick action opens the form", async () => {
      await openFromQuickAction(page, patientId, encounterId);
      await expect(procedureSearch(page)).toHaveText("Add Procedure");
    });

    await test.step("A new row has no date, Completed and Not Specified", async () => {
      await pickProcedure(page, name);
      await expect(dateCell(row)).toHaveText("Pick a date");
      await expect(statusSelect(row)).toHaveText("Completed");
      await expect(outcomeSelect(row)).toHaveText("Not Specified");
      await expect(procedureSearch(page)).toHaveText("Add another Procedure");
      // A new procedure cannot be marked entered in error.
      await expectSelectOptions(page, statusSelect(row), [
        "Completed",
        "Not Done",
        "Stopped",
        "Unknown",
      ]);
      await expectSelectOptions(page, outcomeSelect(row), [
        "Not Specified",
        "Successful",
        "Partially Successful",
        "Unsuccessful",
      ]);
    });

    await test.step("Set the outcome, today as the date, and a note", async () => {
      await chooseOption(page, outcomeSelect(row), "Successful");
      const datePicker = dateCell(row).getByRole("button");
      await expectFutureDaysBlocked(page, datePicker);
      const day = parse(await pickToday(row, page), "dd/MM/yyyy", new Date());
      await expect(datePicker).toHaveText(format(day, "PPP"));
      performed = format(day, "dd MMM yyyy");
      await chooseRowAction(page, row, "Show Details");
      await detailsRow(row).getByRole("textbox", { name: "Note" }).fill(note);
    });

    await test.step("Save; the Procedures panel on the Overview lists it", async () => {
      await submitAndExpectSuccess(page);
      await expectBackOnOverview(page, encounterId);
      const panel = procedurePanel(page);
      await expectTableHeader(panel);
      const entry = procedureRow(panel, name);
      await expect(entry.status).toHaveText("Completed");
      await expect(entry.outcome).toHaveText("Successful");
      await expect(entry.date).toHaveText(performed);
      await expect(entry.info).toHaveAccessibleName("More Actions, Has Note");
      await entry.info.click();
      await page.getByRole("menuitem", { name: "See Note" }).click();
      await expect(visibleText(panel, note)).toBeVisible();
    });

    await test.step("Past Procedures lists it", async () => {
      await openHistoryFromPanel(page, patientId);
      const entry = procedureRow(pastProcedures(page), name);
      await expect(entry.status).toHaveText("Completed");
      await expect(entry.outcome).toHaveText("Successful");
      await expect(entry.date).toHaveText(performed);
    });

    await test.step("Care recorded it on this encounter", async () => {
      const saved = await listProcedures(patientId, encounterId);
      expect(saved).toHaveLength(1);
      expect(await listProcedures(patientId)).toHaveLength(1);
      expect(saved[0]).toMatchObject({
        status: "completed",
        outcome: "successful",
        note,
        code: { display: name },
      });
      expect(
        format(
          new Date(saved[0].occurrence.occurrence_datetime!),
          "dd MMM yyyy",
        ),
      ).toBe(performed);
    });
  });

  test("an already-listed procedure warns and adds a separate row", async ({
    page,
  }) => {
    const listed = await nthValueSetCoding(PROCEDURE_CODES, 0);
    const removed = await nthValueSetCoding(PROCEDURE_CODES, 1);
    await seedProcedures(patientId, encounterId, [{ code: listed }]);
    await seedProcedures(patientId, encounterId, [
      { code: removed, status: "entered_in_error" },
    ]);
    const listedRows = procedureFormRow(page, listed.display);
    const removedRows = procedureFormRow(page, removed.display);

    await test.step("Picking a listed procedure warns, and Care still adds a row", async () => {
      await openProcedureForm(page, { facilityId, patientId, encounterId });
      await expect(listedRows).toHaveCount(1);
      await pickProcedure(page, listed.display);
      await expectAndDismissToast(page, DUPLICATE_WARNING);
      await expect(listedRows).toHaveCount(2);
      await expect(statusSelect(listedRows.last())).toHaveText("Completed");
      await expect(statusSelect(listedRows.last())).toBeEnabled();
    });

    await test.step("A procedure listed only as entered in error does not warn", async () => {
      await expect(removedRows).toHaveCount(1);
      await pickProcedure(page, removed.display);
      await expect(removedRows).toHaveCount(2);
      await expect(statusSelect(removedRows.last())).toHaveText("Completed");
      await expect(
        page
          .locator("li[data-sonner-toast]")
          .filter({ hasText: DUPLICATE_WARNING }),
      ).toHaveCount(0);
    });

    await test.step("Save; the panel lists each new procedure separately", async () => {
      await submitAndExpectSuccess(page);
      await expectBackOnOverview(page, encounterId);
      // Newest first: the two new rows (in form order), then the saved one.
      await expect(
        listedNames(procedurePanel(page), [listed.display, removed.display]),
      ).toHaveText([removed.display, listed.display, listed.display]);
    });

    await test.step("Care recorded two new procedures", async () => {
      const saved = await listProcedures(patientId, encounterId);
      expect(
        saved.map(({ code, status }) => [code.display, status]).sort(),
      ).toEqual(
        [
          [listed.display, "completed"],
          [listed.display, "completed"],
          [removed.display, "completed"],
          [removed.display, "entered_in_error"],
        ].sort(),
      );
    });
  });

  test("Status Reason only for Not Done/Stopped; Remove Procedure drops an unsaved row", async ({
    page,
  }) => {
    const kept = await nthValueSetCoding(PROCEDURE_CODES, 0);
    const dropped = await nthValueSetCoding(PROCEDURE_CODES, 1);
    const { display: reason } = await nthValueSetCoding(
      PROCEDURE_STATUS_REASONS,
      0,
    );
    const row = procedureFormRow(page, kept.display);
    const details = detailsRow(row);
    await openProcedureForm(page, { facilityId, patientId, encounterId });

    await test.step("A Completed procedure has no Status Reason", async () => {
      await pickProcedure(page, kept.display);
      await chooseRowAction(page, row, "Show Details");
      await expect(
        details.getByRole("textbox", { name: "Approximate Date" }),
      ).toBeVisible();
      await expect(details.getByText("Status Reason")).toHaveCount(0);
    });

    await test.step("Not Done and Stopped take a reason", async () => {
      await chooseOption(page, statusSelect(row), "Not Done");
      await expect(statusReasonField(details)).toHaveText(
        "Select Status Reason",
      );
      await pickStatusReason(page, details, reason);
      await chooseOption(page, statusSelect(row), "Stopped");
      await expect(statusReasonField(details)).toHaveText(reason);
    });

    await test.step("Unknown hides the reason and clears it", async () => {
      await chooseOption(page, statusSelect(row), "Unknown");
      await expect(details.getByText("Status Reason")).toHaveCount(0);
      await chooseOption(page, statusSelect(row), "Stopped");
      await expect(statusReasonField(details)).toHaveText(
        "Select Status Reason",
      );
      await pickStatusReason(page, details, reason);
    });

    await test.step("Remove Procedure takes an unsaved row out of the form", async () => {
      const droppedRow = procedureFormRow(page, dropped.display);
      await pickProcedure(page, dropped.display);
      await expect(droppedRow).toHaveCount(1);
      await chooseRowAction(page, droppedRow, "Remove Procedure");
      await expect(droppedRow).toHaveCount(0);
      await expect(row).toHaveCount(1);
    });

    await test.step("Save; Care records only the stopped procedure, with its reason", async () => {
      await submitAndExpectSuccess(page);
      await expectBackOnOverview(page, encounterId);
      await expect(
        procedureRow(procedurePanel(page), kept.display).status,
      ).toHaveText("Stopped");
      await expect(
        visibleText(procedurePanel(page), dropped.display),
      ).toHaveCount(0);
      const saved = await listProcedures(patientId);
      expect(saved).toHaveLength(1);
      expect(saved[0]).toMatchObject({
        status: "stopped",
        status_reason: { display: reason },
        code: { display: kept.display },
      });
    });
  });

  test("an empty or unchanged form is not submitted", async ({ page }) => {
    const code = await nthValueSetCoding(PROCEDURE_CODES, 0);

    await test.step("A form with no procedure is refused before any request", async () => {
      await openProcedureForm(page, { facilityId, patientId, encounterId });
      const writes = trackWrites(page);
      await submitForm(page);
      await expectToast(page, "Validation failed");
      await expect(
        questionBlock(page, "Procedure").getByText("This field is required"),
      ).toBeVisible();
      expect(writes).toEqual([]);
      expect(await listProcedures(patientId)).toEqual([]);
    });

    await test.step("A form with only unchanged saved procedures sends nothing", async () => {
      const [seeded] = await seedProcedures(patientId, encounterId, [
        { code, outcome: "successful" },
      ]);
      await openProcedureForm(page, { facilityId, patientId, encounterId });
      await expect(
        outcomeSelect(procedureFormRow(page, code.display)),
      ).toHaveText("Successful");
      const writes = trackWrites(page);
      await submitForm(page);
      await expectToast(
        page,
        "Nothing to submit yet — answer at least one question",
      );
      expect(writes).toEqual([]);
      expect(await listProcedures(patientId)).toEqual([
        expect.objectContaining({ id: seeded.id, outcome: "successful" }),
      ]);
    });
  });

  test("Cancel with changes asks to discard", async ({ page }) => {
    const { display: name } = await nthValueSetCoding(PROCEDURE_CODES, 0);
    const row = procedureFormRow(page, name);
    const dialog = page.getByRole("alertdialog", {
      name: "Close and discard draft",
    });

    await test.step("Cancel on an unchanged form closes it at once", async () => {
      await openProcedureForm(page, { facilityId, patientId, encounterId });
      await page.getByRole("button", { name: "Cancel", exact: true }).click();
      await expectBackOnOverview(page, encounterId);
      await expect(dialog).toHaveCount(0);
    });

    await test.step("With a new row, Cancel asks first; keep editing", async () => {
      await openProcedureForm(page, { facilityId, patientId, encounterId });
      await pickProcedure(page, name);
      await chooseOption(page, outcomeSelect(row), "Unsuccessful");
      await page.getByRole("button", { name: "Cancel", exact: true }).click();
      await expect(dialog).toContainText(
        "This will clear the draft and unsaved changes for all forms in this session.",
      );
      await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
      await expect(dialog).toHaveCount(0);
      await expect(outcomeSelect(row)).toHaveText("Unsuccessful");
    });

    await test.step("Discard closes the form and saves nothing", async () => {
      await page.getByRole("button", { name: "Cancel", exact: true }).click();
      const listed = waitForPanelList(page, patientId, encounterId);
      await dialog.getByRole("button", { name: "Discard" }).click();
      await expectBackOnOverview(page, encounterId);
      expect(await listed).toBe(0);
      await expect(procedurePanel(page)).toHaveCount(0);
      expect(await listProcedures(patientId)).toEqual([]);
    });

    await test.step("The form opens again without the discarded row", async () => {
      await openProcedureForm(page, { facilityId, patientId, encounterId });
      await expect(procedureSearch(page)).toHaveText("Add Procedure");
      await expect(row).toHaveCount(0);
    });
  });

  test("C shortcut and Encounter Actions → Add Procedure open the form", async ({
    page,
  }) => {
    await test.step("C on the Overview opens the Procedure form", async () => {
      await openOverview(page, { facilityId, patientId, encounterId });
      await expect(
        page
          .getByRole("region", { name: "Quick Actions" })
          .getByRole("link", { name: "Add Procedure", exact: true }),
      ).toBeVisible();
      const rows = waitForProcedureRows(page, patientId, encounterId);
      await page.keyboard.press("c");
      await rows;
      await expectProcedureForm(page, encounterId);
      await page.getByRole("button", { name: "Cancel", exact: true }).click();
      await expectBackOnOverview(page, encounterId);
    });

    await test.step("Encounter Actions → Add Procedure opens it too", async () => {
      const dialog = await openEncounterActions(page);
      const rows = waitForProcedureRows(page, patientId, encounterId);
      await encounterAction(dialog, "Add Procedure").click();
      await rows;
      await expectProcedureForm(page, encounterId);
      await expect(procedureSearch(page)).toHaveText("Add Procedure");
    });
  });
});

test.describe("Record a procedure as Staff", () => {
  test.use({ storageState: "tests/.auth/staff.json", viewport: WIDE_VIEWPORT });

  test("Staff can fill the form but the save is refused", async ({ page }) => {
    const facilityId = getFacilityId();
    const { patientId, encounterId } =
      await createQuestionnaireEncounter(facilityId);
    const { display: name } = await nthValueSetCoding(PROCEDURE_CODES, 0);
    const row = procedureFormRow(page, name);

    await test.step("Staff opens the form from the Procedures quick action", async () => {
      await openOverview(page, { facilityId, patientId, encounterId });
      await openFromQuickAction(page, patientId, encounterId);
    });

    await test.step("Staff fills it in; Care refuses the save", async () => {
      await pickProcedure(page, name);
      await chooseOption(page, outcomeSelect(row), "Successful");
      await submitForm(page);
      await expectSubmitRefused(page);
      await expect(page).toHaveURL(/\/questionnaire\/procedure/);
      await expect(outcomeSelect(row)).toHaveText("Successful");
      expect(await listProcedures(patientId)).toEqual([]);
    });
  });
});
