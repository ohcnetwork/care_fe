import { faker } from "@faker-js/faker";
import { expect, test } from "@playwright/test";
import { nthValueSetCoding } from "tests/helper/clinicalRecords";
import {
  chooseOption,
  expectSubmitRefused,
  visibleText,
} from "tests/helper/clinicalRecordsUi";
import { setEncounterStatus } from "tests/helper/encounter";
import { listProcedures, seedProcedures } from "tests/helper/procedure";
import {
  createQuestionnaireEncounter,
  submitAndExpectSuccess,
  submitForm,
} from "tests/helper/questionnaire";
import { getFacilityId } from "tests/support/facilityId";

import {
  dateCell,
  detailsRow,
  expectBackOnOverview,
  expectSelectOptions,
  openFormFromPanel,
  openHistoryFromPanel,
  openOverview,
  openProcedureForm,
  outcomeSelect,
  pastProcedures,
  PROCEDURE_CODES,
  PROCEDURE_STATUS_REASONS,
  procedureFormPath,
  procedureFormRow,
  procedurePanel,
  procedureRow,
  statusReasonField,
  statusSelect,
  WIDE_VIEWPORT,
} from "./procedureUi";

test.use({ viewport: WIDE_VIEWPORT });

test.describe("Update a procedure", () => {
  test.use({ storageState: "tests/.auth/user.json" });

  let facilityId: string;
  let patientId: string;
  let encounterId: string;

  test.beforeEach(async () => {
    facilityId = getFacilityId();
    ({ patientId, encounterId } =
      await createQuestionnaireEncounter(facilityId));
  });

  test("Edit pencil → change a saved procedure's outcome, date and note; the panel and Past Procedures show it, and only that row is sent", async ({
    page,
  }) => {
    const changed = await nthValueSetCoding(PROCEDURE_CODES, 0);
    const untouched = await nthValueSetCoding(PROCEDURE_CODES, 1);
    const oldNote = faker.lorem.sentence();
    const newNote = faker.lorem.sentence();
    const [seeded] = await seedProcedures(patientId, encounterId, [
      {
        code: changed,
        outcome: "successful",
        occurrence: { occurrence_string: "Around 2015" },
        note: oldNote,
      },
    ]);
    await seedProcedures(patientId, encounterId, [
      { code: untouched, status: "not_done" },
    ]);
    const row = procedureFormRow(page, changed.display);
    const details = detailsRow(row);
    const panel = procedurePanel(page);

    await test.step("The Edit pencil opens the form with the saved rows", async () => {
      await openOverview(page, { facilityId, patientId, encounterId });
      await openFormFromPanel(page, patientId, encounterId);
      await expect(dateCell(row)).toHaveText("Around 2015");
      await expect(statusSelect(row)).toHaveText("Completed");
      await expect(outcomeSelect(row)).toHaveText("Successful");
      // A row with details opens with them shown.
      await expect(
        details.getByRole("textbox", { name: "Approximate Date" }),
      ).toHaveValue("Around 2015");
      await expect(details.getByRole("textbox", { name: "Note" })).toHaveValue(
        oldNote,
      );
      const other = procedureFormRow(page, untouched.display);
      await expect(statusSelect(other)).toHaveText("Not Done");
      await expect(outcomeSelect(other)).toHaveText("Not Specified");
      // A saved procedure can be marked entered in error from Status.
      await expectSelectOptions(page, statusSelect(row), [
        "Completed",
        "Not Done",
        "Stopped",
        "Unknown",
        "Entered in Error",
      ]);
    });

    await test.step("Change the outcome, the approximate date and the note; save", async () => {
      await chooseOption(page, outcomeSelect(row), "Partially Successful");
      await details
        .getByRole("textbox", { name: "Approximate Date" })
        .fill("Spring 2019");
      await expect(dateCell(row)).toHaveText("Spring 2019");
      await details.getByRole("textbox", { name: "Note" }).fill(newNote);
      // The form sends its saves in one batch request.
      const batch = page.waitForRequest(
        (request) =>
          request.method() === "POST" &&
          request.url().includes("/api/v1/batch_requests/"),
      );
      await submitAndExpectSuccess(page);
      const { requests } = (await batch).postDataJSON() as {
        requests: { url: string; body: { datapoints?: { id?: string }[] } }[];
      };
      const upserts = requests.filter(({ url }) =>
        url.endsWith(`/patient/${patientId}/procedure/upsert/`),
      );
      expect(upserts).toHaveLength(1);
      expect(upserts[0].body.datapoints?.map(({ id }) => id)).toEqual([
        seeded.id,
      ]);
      await expectBackOnOverview(page, encounterId);
    });

    await test.step("The panel shows the new values, after a reload too", async () => {
      for (const reload of [false, true]) {
        if (reload) await page.reload();
        const entry = procedureRow(panel, changed.display);
        await expect(entry.status).toHaveText("Completed");
        await expect(entry.outcome).toHaveText("Partially Successful");
        await expect(entry.date).toHaveText("Spring 2019");
        await expect(procedureRow(panel, untouched.display).status).toHaveText(
          "Not Done",
        );
      }
      await procedureRow(panel, changed.display).info.click();
      await page.getByRole("menuitem", { name: "See Note" }).click();
      await expect(visibleText(panel, newNote)).toBeVisible();
      await expect(visibleText(panel, oldNote)).toHaveCount(0);
    });

    await test.step("Past Procedures shows the new values", async () => {
      await openHistoryFromPanel(page, patientId);
      const entry = procedureRow(pastProcedures(page), changed.display);
      await expect(entry.outcome).toHaveText("Partially Successful");
      await expect(entry.date).toHaveText("Spring 2019");
    });

    await test.step("Care changed only that procedure, in its encounter", async () => {
      const saved = await listProcedures(patientId, encounterId);
      expect(saved).toHaveLength(2);
      expect(saved.find(({ id }) => id === seeded.id)).toMatchObject({
        status: "completed",
        outcome: "partially_successful",
        occurrence: { occurrence_string: "Spring 2019" },
        note: newNote,
      });
      expect(saved.find(({ id }) => id !== seeded.id)).toMatchObject({
        status: "not_done",
        outcome: null,
        note: null,
      });
    });
  });

  test("Stopped → Completed clears the Status Reason", async ({ page }) => {
    const code = await nthValueSetCoding(PROCEDURE_CODES, 0);
    const reason = await nthValueSetCoding(PROCEDURE_STATUS_REASONS, 0);
    await seedProcedures(patientId, encounterId, [
      {
        code,
        status: "stopped",
        statusReason: reason,
        outcome: "unsuccessful",
      },
    ]);
    const row = procedureFormRow(page, code.display);
    const details = detailsRow(row);

    await test.step("The stopped procedure opens with its Status Reason", async () => {
      await openProcedureForm(page, { facilityId, patientId, encounterId });
      await expect(statusSelect(row)).toHaveText("Stopped");
      await expect(statusReasonField(details)).toHaveText(reason.display);
    });

    await test.step("Completed hides the reason; save", async () => {
      await chooseOption(page, statusSelect(row), "Completed");
      await expect(details.getByText("Status Reason")).toHaveCount(0);
      await submitAndExpectSuccess(page);
      await expectBackOnOverview(page, encounterId);
      const entry = procedureRow(procedurePanel(page), code.display);
      await expect(entry.status).toHaveText("Completed");
      await expect(entry.outcome).toHaveText("Unsuccessful");
    });

    await test.step("Care saved it without a reason", async () => {
      const [saved] = await listProcedures(patientId, encounterId);
      expect(saved).toMatchObject({
        status: "completed",
        status_reason: null,
        outcome: "unsuccessful",
      });
    });
  });

  test("closed encounter: the panel lists procedures but has no Edit pencil or Procedures quick action", async ({
    page,
  }) => {
    const code = await nthValueSetCoding(PROCEDURE_CODES, 0);
    await seedProcedures(patientId, encounterId, [
      { code, outcome: "successful" },
    ]);
    await setEncounterStatus(encounterId, "completed");
    const panel = procedurePanel(page);

    await test.step("The Overview lists the procedure read-only", async () => {
      await openOverview(page, { facilityId, patientId, encounterId });
      await expect(
        page.getByRole("button", { name: "Status History: Completed" }),
      ).toBeVisible();
      await expect(procedureRow(panel, code.display).outcome).toHaveText(
        "Successful",
      );
      await expect(
        panel.getByRole("link", { name: "View History" }),
      ).toBeVisible();
      await expect(
        panel.getByRole("link", { name: "Edit", exact: true }),
      ).toHaveCount(0);
      await expect(
        page.getByRole("region", { name: "Quick Actions" }),
      ).toHaveCount(0);
      await expect(
        page.getByRole("link", { name: "Add Procedure", exact: true }),
      ).toHaveCount(0);
    });

    await test.step("The form opened by its address cannot save", async () => {
      await openProcedureForm(page, { facilityId, patientId, encounterId });
      const row = procedureFormRow(page, code.display);
      await chooseOption(page, outcomeSelect(row), "Unsuccessful");
      await submitForm(page);
      await expectSubmitRefused(page);
      const [saved] = await listProcedures(patientId, encounterId);
      expect(saved.outcome).toBe("successful");
    });
  });
});

test.describe("Update a procedure as Staff", () => {
  test.use({ storageState: "tests/.auth/staff.json" });

  test("Staff sees the Edit pencil, but Care refuses the change", async ({
    page,
  }) => {
    const facilityId = getFacilityId();
    const { patientId, encounterId } =
      await createQuestionnaireEncounter(facilityId);
    const code = await nthValueSetCoding(PROCEDURE_CODES, 0);
    await seedProcedures(patientId, encounterId, [
      { code, outcome: "successful" },
    ]);
    const row = procedureFormRow(page, code.display);

    await test.step("Staff changes the outcome with the Edit pencil and saves", async () => {
      await openOverview(page, { facilityId, patientId, encounterId });
      await openFormFromPanel(page, patientId, encounterId);
      await chooseOption(page, outcomeSelect(row), "Unsuccessful");
      await submitForm(page);
    });

    await test.step("Care refuses the change and keeps the saved outcome", async () => {
      await expectSubmitRefused(page);
      await expect(page).toHaveURL(
        new RegExp(
          `${procedureFormPath(facilityId, patientId, encounterId)}(\\?.*)?$`,
        ),
      );
      const [saved] = await listProcedures(patientId, encounterId);
      expect(saved.outcome).toBe("successful");
    });
  });
});
