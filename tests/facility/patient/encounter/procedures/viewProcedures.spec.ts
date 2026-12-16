import { faker } from "@faker-js/faker";
import { expect, test } from "@playwright/test";
import { format } from "date-fns";
import { nthValueSetCoding, type Coding } from "tests/helper/clinicalRecords";
import { updatesUrl, visibleText } from "tests/helper/clinicalRecordsUi";
import {
  createTestEncounter,
  setEncounterStatus,
} from "tests/helper/encounter";
import { seedProcedures } from "tests/helper/procedure";
import { createQuestionnaireEncounter } from "tests/helper/questionnaire";
import { apiRequest } from "tests/helper/roleUser";
import { getFacilityId } from "tests/support/facilityId";

import {
  expectTableHeader,
  listedNames,
  openHistoryFromPanel,
  openOverview,
  pastProcedures,
  PROCEDURE_CODES,
  PROCEDURE_STATUS_REASONS,
  procedurePanel,
  procedureRow,
  waitForPanelList,
  WIDE_VIEWPORT,
} from "./procedureUi";

test.use({ storageState: "tests/.auth/user.json" });

/** The first `count` codes of the procedure value set. */
async function procedureCodes(count: number): Promise<Coding[]> {
  const codes: Coding[] = [];
  for (let index = 0; index < count; index++) {
    codes.push(await nthValueSetCoding(PROCEDURE_CODES, index));
  }
  return codes;
}

test.describe("View a patient's procedures", () => {
  let facilityId: string;
  let patientId: string;
  let encounterId: string;

  test.beforeEach(async () => {
    facilityId = getFacilityId();
    ({ patientId, encounterId } =
      await createQuestionnaireEncounter(facilityId));
  });

  test.describe("in a wide window", () => {
    test.use({ viewport: WIDE_VIEWPORT });

    test("Procedures panel shows status, outcome, date and notes", async ({
      page,
    }) => {
      const [approximate, stopped, notDone, period, removed] =
        await procedureCodes(5);
      const reason = await nthValueSetCoding(PROCEDURE_STATUS_REASONS, 0);
      const note = faker.lorem.sentence();
      const panel = procedurePanel(page);

      await test.step("Record four procedures, then one entered in error", async () => {
        // One upsert each, so each has its own recorded time (oldest first).
        await seedProcedures(patientId, encounterId, [
          {
            code: approximate,
            outcome: "successful",
            occurrence: { occurrence_string: "Around 2015" },
            note,
          },
        ]);
        await seedProcedures(patientId, encounterId, [
          {
            code: stopped,
            status: "stopped",
            statusReason: reason,
            outcome: "partially_successful",
            occurrence: { occurrence_datetime: "2024-03-05T12:00:00Z" },
          },
        ]);
        await seedProcedures(patientId, encounterId, [
          { code: notDone, status: "not_done" },
        ]);
        await seedProcedures(patientId, encounterId, [
          {
            code: period,
            status: "unknown",
            outcome: "unsuccessful",
            occurrence: {
              occurrence_period: {
                start: "2024-01-10T12:00:00Z",
                end: "2024-01-12T12:00:00Z",
              },
            },
          },
        ]);
        await seedProcedures(patientId, encounterId, [
          { code: removed, status: "entered_in_error" },
        ]);
      });

      await test.step("The panel lists them newest first, without the one entered in error", async () => {
        const listed = waitForPanelList(page, patientId, encounterId);
        await openOverview(page, { facilityId, patientId, encounterId });
        expect(await listed).toBe(4);
        await expectTableHeader(panel);
        await expect(
          listedNames(panel, [
            approximate.display,
            stopped.display,
            notDone.display,
            period.display,
            removed.display,
          ]),
        ).toHaveText([
          period.display,
          notDone.display,
          stopped.display,
          approximate.display,
        ]);
      });

      await test.step("Each row shows its status, outcome and date performed", async () => {
        const rows = [
          [approximate, "Completed", "Successful", "Around 2015"],
          [stopped, "Stopped", "Partially Successful", "05 Mar 2024"],
          [notDone, "Not Done", "-", "-"],
          [period, "Unknown", "Unsuccessful", "10 Jan 2024 – 12 Jan 2024"],
        ] as const;
        for (const [code, status, outcome, date] of rows) {
          const row = procedureRow(panel, code.display);
          await expect(row.status).toHaveText(status);
          await expect(row.outcome).toHaveText(outcome);
          await expect(row.date).toHaveText(date);
        }
      });

      await test.step("Only the row with a note has the note dot; See Note shows it", async () => {
        const row = procedureRow(panel, approximate.display);
        await expect(row.info).toHaveAccessibleName("More Actions, Has Note");
        await expect(
          procedureRow(panel, stopped.display).info,
        ).toHaveAccessibleName("More Actions");
        await row.info.click();
        const menu = page.getByRole("menu");
        // The encounter's own panel does not link back to the encounter.
        await expect(menu.getByRole("menuitem")).toHaveText(["See Note"]);
        await menu.getByRole("menuitem", { name: "See Note" }).click();
        await expect(visibleText(panel, note)).toBeVisible();
        await panel
          .getByRole("button", { name: "Hide note" })
          .filter({ visible: true })
          .click();
        await expect(visibleText(panel, note)).toHaveCount(0);
      });

      await test.step("A row without a note has no See Note", async () => {
        await procedureRow(panel, stopped.display).info.click();
        await expect(page.getByRole("menu")).toBeVisible();
        await expect(page.getByRole("menuitem")).toHaveCount(0);
        await page.keyboard.press("Escape");
        await expect(page.getByRole("menu")).toHaveCount(0);
      });

      await test.step("Collapse hides the list; Expand shows it again", async () => {
        await panel.getByRole("button", { name: "Collapse" }).click();
        await expect(visibleText(panel, approximate.display)).toHaveCount(0);
        await panel.getByRole("button", { name: "Expand" }).click();
        await expect(
          procedureRow(panel, approximate.display).status,
        ).toHaveText("Completed");
      });
    });

    test("Past Procedures groups by year and recorded day and leaves out entered in error", async ({
      page,
    }) => {
      const [earlier, later, removed] = await procedureCodes(3);
      const note = faker.lorem.sentence();
      const firstEncounterId = encounterId;
      let currentEncounterId = "";
      let patientName = "";
      const tab = pastProcedures(page);

      await test.step("Record procedures on an earlier, closed encounter and on the current one", async () => {
        await seedProcedures(patientId, firstEncounterId, [
          { code: earlier, outcome: "successful", note },
        ]);
        await seedProcedures(patientId, firstEncounterId, [
          { code: removed, status: "entered_in_error" },
        ]);
        await setEncounterStatus(firstEncounterId, "completed");
        currentEncounterId = await createTestEncounter(facilityId, patientId);
        await seedProcedures(patientId, currentEncounterId, [
          { code: later, status: "not_done" },
        ]);
        patientName = (
          await apiRequest<{ name: string }>(`/api/v1/patient/${patientId}/`)
        ).name;
      });

      await test.step("The current encounter's panel lists only its own procedure", async () => {
        await openOverview(page, {
          facilityId,
          patientId,
          encounterId: currentEncounterId,
        });
        const panel = procedurePanel(page);
        await expect(procedureRow(panel, later.display).status).toHaveText(
          "Not Done",
        );
        await expect(visibleText(panel, earlier.display)).toHaveCount(0);
      });

      await test.step("History opens Past Procedures in the patient's clinical history", async () => {
        await openHistoryFromPanel(page, patientId);
        await expect(
          page.getByRole("tab", { name: "Past Procedures", selected: true }),
        ).toBeVisible();
        await expect(
          page.getByRole("heading", {
            name: `${patientName}'s clinical history`,
          }),
        ).toBeVisible();
      });

      await test.step("It lists both encounters' procedures under the day they were recorded", async () => {
        const today = new Date();
        await expect(tab.getByRole("heading", { level: 2 })).toHaveText([
          format(today, "yyyy"),
        ]);
        await expect(tab.getByRole("heading", { level: 3 })).toHaveText([
          format(today, "dd MMMM, yyyy"),
        ]);
        await expectTableHeader(tab);
        await expect(
          listedNames(tab, [earlier.display, later.display, removed.display]),
        ).toHaveText([later.display, earlier.display]);
        const row = procedureRow(tab, earlier.display);
        await expect(row.status).toHaveText("Completed");
        await expect(row.outcome).toHaveText("Successful");
        await expect(row.date).toHaveText("-");
      });

      await test.step("See Note shows the note of a procedure", async () => {
        const row = procedureRow(tab, earlier.display);
        await expect(row.info).toHaveAccessibleName("More Actions, Has Note");
        await row.info.click();
        await page.getByRole("menuitem", { name: "See Note" }).click();
        await expect(visibleText(tab, note)).toBeVisible();
      });

      await test.step("Back to Encounter returns to the current encounter", async () => {
        await page.getByRole("button", { name: "Back to Encounter" }).click();
        await expect(page).toHaveURL(updatesUrl(currentEncounterId));
        await expect(
          procedureRow(procedurePanel(page), later.display).status,
        ).toHaveText("Not Done");
      });
    });

    test("Past Procedures names who recorded a procedure and opens the encounter that recorded it", async ({
      page,
    }) => {
      test.fixme(
        true,
        "Expected Reported by: <user> and Go to Encounter to the recording encounter; the list API (care ProcedureReadSpec) returns no created_by or encounter, so no reporter shows and Go to Encounter opens /encounter/undefined/updates (src/components/Patient/procedures/ProcedureTable.tsx:179, :245)",
      );
      const [code] = await procedureCodes(1);
      const note = faker.lorem.sentence();
      await seedProcedures(patientId, encounterId, [{ code, note }]);
      const admin = await apiRequest<{ first_name: string; last_name: string }>(
        "/api/v1/users/getcurrentuser/",
      );

      await page.goto(
        `/facility/${facilityId}/patient/${patientId}/history/procedures`,
      );
      await procedureRow(pastProcedures(page), code.display).info.click();
      const menu = page.getByRole("menu");
      await expect(menu.getByText("Reported by:")).toBeVisible();
      await expect(
        menu.getByText(`${admin.first_name} ${admin.last_name}`, {
          exact: true,
        }),
      ).toBeVisible();
      await menu.getByRole("menuitem", { name: "Go to Encounter" }).click();
      await expect(page).toHaveURL(updatesUrl(encounterId));
      await expect(
        procedureRow(procedurePanel(page), code.display).status,
      ).toHaveText("Completed");
    });

    test("Clinical History from the patient profile opens Past Procedures and returns with Back to Patient", async ({
      page,
    }) => {
      const [code] = await procedureCodes(1);
      await seedProcedures(patientId, encounterId, [
        { code, outcome: "partially_successful" },
      ]);
      const profileUrl = `/facility/${facilityId}/patient/${patientId}`;

      await test.step("The profile's Clinical History tab opens the clinical history", async () => {
        await page.goto(profileUrl);
        await page.getByRole("tab", { name: "Clinical History" }).click();
        await expect(page).toHaveURL(
          new RegExp(`/patient/${patientId}/history/[a-z_]+$`),
        );
      });

      await test.step("The Past Procedures tab lists the procedure", async () => {
        await page.getByRole("tab", { name: "Past Procedures" }).click();
        await expect(page).toHaveURL(
          new RegExp(`/patient/${patientId}/history/procedures$`),
        );
        const row = procedureRow(pastProcedures(page), code.display);
        await expect(row.status).toHaveText("Completed");
        await expect(row.outcome).toHaveText("Partially Successful");
      });

      await test.step("Back to Patient returns to the profile", async () => {
        await expect(
          page.getByRole("button", { name: "Back to Encounter" }),
        ).toHaveCount(0);
        await page.getByRole("button", { name: "Back to Patient" }).click();
        await expect(page).toHaveURL(new RegExp(`${profileUrl}$`));
        await expect(
          page.getByRole("tab", { name: "Clinical History" }),
        ).toBeVisible();
      });
    });

    test("with nothing to list, there is no panel and Past Procedures says none were recorded", async ({
      page,
    }) => {
      const [removed] = await procedureCodes(1);
      await seedProcedures(patientId, encounterId, [
        { code: removed, status: "entered_in_error" },
      ]);

      await test.step("Only a procedure entered in error: the Overview has no Procedures panel", async () => {
        const listed = waitForPanelList(page, patientId, encounterId);
        await openOverview(page, { facilityId, patientId, encounterId });
        expect(await listed).toBe(0);
        await expect(
          page
            .getByRole("region", { name: "Quick Actions" })
            .getByRole("link", { name: "Add Procedure", exact: true }),
        ).toBeVisible();
        await expect(procedurePanel(page)).toHaveCount(0);
      });

      await test.step("Past Procedures shows its empty state", async () => {
        await page.goto(
          `/facility/${facilityId}/patient/${patientId}/history/procedures`,
        );
        const tab = pastProcedures(page);
        await expect(
          tab.getByText("No Procedures", { exact: true }),
        ).toBeVisible();
        await expect(
          tab.getByText("No procedures have been recorded", { exact: true }),
        ).toBeVisible();
        await expect(tab.getByText(removed.display)).toHaveCount(0);
      });
    });

    test("the panel loads 14 procedures at a time and Past Procedures 30", async ({
      page,
    }) => {
      const [code] = await procedureCodes(1);
      await seedProcedures(
        patientId,
        encounterId,
        Array.from({ length: 31 }, () => ({ code })),
      );
      const panel = procedurePanel(page);
      const loadMore = (scope: typeof panel) =>
        scope.getByRole("button", { name: "Load More" });

      await test.step("The panel shows 14, then 14 more for each Load More", async () => {
        await openOverview(page, { facilityId, patientId, encounterId });
        const rows = visibleText(panel, code.display);
        await expect(rows).toHaveCount(14);
        await loadMore(panel).click();
        await expect(rows).toHaveCount(28);
        await loadMore(panel).click();
        await expect(rows).toHaveCount(31);
        await expect(loadMore(panel)).toHaveCount(0);
      });

      await test.step("Past Procedures shows 30, then the rest", async () => {
        await openHistoryFromPanel(page, patientId);
        const tab = pastProcedures(page);
        const rows = visibleText(tab, code.display);
        await expect(rows).toHaveCount(30);
        await loadMore(tab).click();
        await expect(rows).toHaveCount(31);
        await expect(loadMore(tab)).toHaveCount(0);
      });
    });
  });

  test("in a 1280px window the panel shows each procedure as a card", async ({
    page,
  }) => {
    const [code] = await procedureCodes(1);
    const note = faker.lorem.sentence();
    await seedProcedures(patientId, encounterId, [
      {
        code,
        status: "stopped",
        outcome: "unsuccessful",
        occurrence: { occurrence_string: "Last spring" },
        note,
      },
    ]);
    const panel = procedurePanel(page);
    const name = visibleText(panel, code.display);
    const card = name.locator("xpath=../..");

    await test.step("Open the encounter's Overview", async () => {
      await openOverview(page, { facilityId, patientId, encounterId });
    });

    await test.step("The procedure is a card that labels its own fields", async () => {
      await expect(name).toBeVisible();
      // The table header is not shown; each card labels its own fields.
      await expect(visibleText(panel, "Status")).toHaveCount(0);
      await expect(card).toContainText("Stopped");
      await expect(card).toContainText("Outcome Unsuccessful", {
        useInnerText: true,
      });
      await expect(card).toContainText("Date Performed Last spring", {
        useInnerText: true,
      });
    });

    await test.step("See Note shows the note", async () => {
      await card
        .getByRole("button", { name: "More Actions, Has Note" })
        .click();
      await page.getByRole("menuitem", { name: "See Note" }).click();
      await expect(card.getByText(note, { exact: true })).toBeVisible();
    });
  });
});
