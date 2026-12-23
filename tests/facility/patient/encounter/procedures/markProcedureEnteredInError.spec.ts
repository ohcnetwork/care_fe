import { expect, test } from "@playwright/test";
import { nthValueSetCoding } from "tests/helper/clinicalRecords";
import {
  chooseOption,
  chooseRowAction,
  closePopup,
  openRowMenu,
  rowActions,
  visibleText,
} from "tests/helper/clinicalRecordsUi";
import { listProcedures, seedProcedures } from "tests/helper/procedure";
import {
  createQuestionnaireEncounter,
  submitAndExpectSuccess,
} from "tests/helper/questionnaire";
import { getFacilityId } from "tests/support/facilityId";

import {
  dateCell,
  detailsRow,
  expectBackOnOverview,
  expectSelectOptions,
  listedNames,
  openFormFromPanel,
  openHistoryFromPanel,
  openOverview,
  outcomeSelect,
  pastProcedures,
  PROCEDURE_CODES,
  PROCEDURE_STATUS_REASONS,
  procedureFormRow,
  procedurePanel,
  procedureRow,
  statusReasonField,
  statusSelect,
  waitForPanelList,
  WIDE_VIEWPORT,
} from "./procedureUi";

test.use({ storageState: "tests/.auth/user.json", viewport: WIDE_VIEWPORT });

test.describe("Mark a procedure as entered in error", () => {
  let facilityId: string;
  let patientId: string;
  let encounterId: string;

  test.beforeEach(async () => {
    facilityId = getFacilityId();
    ({ patientId, encounterId } =
      await createQuestionnaireEncounter(facilityId));
  });

  test("Remove Procedure marks a saved procedure; it leaves the panel and Past Procedures and is locked in the form", async ({
    page,
  }) => {
    const removed = await nthValueSetCoding(PROCEDURE_CODES, 0);
    const kept = await nthValueSetCoding(PROCEDURE_CODES, 1);
    const reason = await nthValueSetCoding(PROCEDURE_STATUS_REASONS, 0);
    const [seeded] = await seedProcedures(patientId, encounterId, [
      {
        code: removed,
        status: "stopped",
        statusReason: reason,
        outcome: "partially_successful",
      },
    ]);
    await seedProcedures(patientId, encounterId, [
      { code: kept, outcome: "successful" },
    ]);
    const panel = procedurePanel(page);
    const removedRow = procedureFormRow(page, removed.display);
    const keptRow = procedureFormRow(page, kept.display);
    const names = [removed.display, kept.display];

    await test.step("The panel lists both procedures", async () => {
      await openOverview(page, { facilityId, patientId, encounterId });
      await expect(listedNames(panel, names)).toHaveText([
        kept.display,
        removed.display,
      ]);
    });

    await test.step("Remove Procedure sets the saved row's Status to Entered in Error", async () => {
      await openFormFromPanel(page, patientId, encounterId);
      await chooseRowAction(page, removedRow, "Remove Procedure");
      // A saved procedure stays in the form, marked rather than dropped.
      await expect(statusSelect(removedRow)).toHaveText("Entered in Error");
      await expect(outcomeSelect(removedRow)).toHaveText(
        "Partially Successful",
      );
      await openRowMenu(page, removedRow);
      await expect(
        page.getByRole("menuitem", { name: "Already marked as error" }),
      ).toBeDisabled();
      await expect(
        page.getByRole("menuitem", { name: "Remove Procedure" }),
      ).toHaveCount(0);
      await closePopup(page);
      // Not locked until it is saved.
      await expect(statusSelect(removedRow)).toBeEnabled();
    });

    await test.step("Save; the panel no longer lists it", async () => {
      await submitAndExpectSuccess(page);
      await expectBackOnOverview(page, encounterId);
      await expect(listedNames(panel, names)).toHaveText([kept.display]);
      await expect(procedureRow(panel, kept.display).status).toHaveText(
        "Completed",
      );
    });

    await test.step("Past Procedures leaves it out", async () => {
      await openHistoryFromPanel(page, patientId);
      await expect(listedNames(pastProcedures(page), names)).toHaveText([
        kept.display,
      ]);
      await page.getByRole("button", { name: "Back to Encounter" }).click();
      await expectBackOnOverview(page, encounterId);
    });

    await test.step("The reopened form keeps the row, faded and locked", async () => {
      await openFormFromPanel(page, patientId, encounterId);
      await expect(statusSelect(removedRow)).toHaveText("Entered in Error");
      await expect(statusSelect(removedRow)).toBeDisabled();
      await expect(outcomeSelect(removedRow)).toBeDisabled();
      await expect(dateCell(removedRow).getByRole("button")).toBeDisabled();
      await expect(rowActions(removedRow)).toBeDisabled();
      await expect(statusSelect(keptRow)).toBeEnabled();
      await expect(rowActions(keptRow)).toBeEnabled();
    });

    await test.step("Care kept the record, with its other values", async () => {
      const saved = await listProcedures(patientId, encounterId);
      expect(saved).toHaveLength(2);
      expect(saved.find(({ id }) => id === seeded.id)).toMatchObject({
        status: "entered_in_error",
        status_reason: { display: reason.display },
        outcome: "partially_successful",
      });
    });
  });

  test("marking the only procedure through Status hides the Procedures panel", async ({
    page,
  }) => {
    const code = await nthValueSetCoding(PROCEDURE_CODES, 0);
    const reason = await nthValueSetCoding(PROCEDURE_STATUS_REASONS, 0);
    await seedProcedures(patientId, encounterId, [
      { code, status: "not_done", statusReason: reason },
    ]);
    const row = procedureFormRow(page, code.display);
    const details = detailsRow(row);

    await test.step("Status offers Entered in Error for the saved procedure", async () => {
      await openOverview(page, { facilityId, patientId, encounterId });
      await expect(
        procedureRow(procedurePanel(page), code.display).status,
      ).toHaveText("Not Done");
      await openFormFromPanel(page, patientId, encounterId);
      await expect(statusReasonField(details)).toHaveText(reason.display);
      await expectSelectOptions(page, statusSelect(row), [
        "Completed",
        "Not Done",
        "Stopped",
        "Unknown",
        "Entered in Error",
      ]);
    });

    await test.step("Entered in Error hides the Status Reason; the row stays editable until saved", async () => {
      await chooseOption(page, statusSelect(row), "Entered in Error");
      await expect(details.getByText("Status Reason")).toHaveCount(0);
      await expect(statusSelect(row)).toBeEnabled();
    });

    await test.step("Save; with nothing left to list, the panel is gone", async () => {
      const listed = waitForPanelList(page, patientId, encounterId);
      await submitAndExpectSuccess(page);
      await expectBackOnOverview(page, encounterId);
      expect(await listed).toBe(0);
      await expect(
        page
          .getByRole("region", { name: "Quick Actions" })
          .getByRole("link", { name: "Add Procedure", exact: true }),
      ).toBeVisible();
      await expect(procedurePanel(page)).toHaveCount(0);
    });

    await test.step("Past Procedures has nothing to show", async () => {
      await page.goto(
        `/facility/${facilityId}/patient/${patientId}/history/procedures`,
      );
      const tab = pastProcedures(page);
      await expect(
        tab.getByText("No Procedures", { exact: true }),
      ).toBeVisible();
      await expect(visibleText(tab, code.display)).toHaveCount(0);
    });

    await test.step("Care kept it as entered in error, without the reason", async () => {
      const [saved] = await listProcedures(patientId, encounterId);
      expect(saved).toMatchObject({
        status: "entered_in_error",
        status_reason: null,
      });
    });
  });
});
