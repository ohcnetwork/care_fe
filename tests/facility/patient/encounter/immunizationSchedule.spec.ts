import { faker } from "@faker-js/faker";
import { expect, type Page, type Request, test } from "@playwright/test";
import { differenceInCalendarDays, parseISO } from "date-fns";
import {
  createTestEncounter,
  setEncounterStatus,
} from "tests/helper/encounter";
import {
  addRecommendations,
  createPolicy,
  policyDose,
  type RecommendationSeed,
} from "tests/helper/immunization";
import {
  administeredList,
  dateFromToday,
  displayDate,
  immunizationHistoryUrl,
  immunizationsTabUrl,
  rowBadge,
  scheduleList,
  scheduleRow,
  VACCINE_DISPLAY,
} from "tests/helper/immunizationUi";
import { createTestPatient } from "tests/helper/patient";
import { apiRequest } from "tests/helper/roleUser";
import { expectAndDismissToast, expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

import type { ImmunizationRead } from "../../../../src/types/emr/immunization/immunization";
import type { ImmunizationRecommendationRead } from "../../../../src/types/emr/immunizationRecommendation/immunizationRecommendation";

/**
 * The immunization schedule of a patient against the real API, as a Nurse
 * (Nurse in the facility's root organization, so in every encounter of the
 * facility): applying a policy, recording a scheduled dose and changing a
 * recommendation's status, and the refusals when the recommendation belongs
 * to a closed encounter. Each test has its own patient (born 1990-01-15).
 */
test.use({ storageState: "tests/.auth/nurse.json" });

const VACCINE = VACCINE_DISPLAY.hepatitisB;
const DATE_OF_BIRTH = "1990-01-15";

interface Paginated<T> {
  count: number;
  results: T[];
}

function listRecommendations(patientId: string, encounterId?: string) {
  return apiRequest<Paginated<ImmunizationRecommendationRead>>(
    `/api/v1/patient/${patientId}/immunization/recommendation/?limit=100${
      encounterId ? `&encounter=${encounterId}` : ""
    }`,
  );
}

function getRecommendation(patientId: string, id: string) {
  return apiRequest<ImmunizationRecommendationRead>(
    `/api/v1/patient/${patientId}/immunization/recommendation/${id}/`,
  );
}

function listRecords(patientId: string) {
  return apiRequest<
    Paginated<ImmunizationRead & { recommendation: string | null }>
  >(`/api/v1/patient/${patientId}/immunization/record/?limit=100`);
}

/** A due recommendation in series "Hepatitis B" of `total` doses. */
function dose(
  number: number,
  total: number,
  fields: RecommendationSeed = {},
): RecommendationSeed {
  return {
    series: "Hepatitis B",
    dose_number: String(number),
    series_number: String(total),
    ...fields,
  };
}

function recordDoseButton(page: Page, doseLabel: string) {
  return scheduleRow(page, doseLabel).getByRole("button", {
    name: `Record dose of ${VACCINE}`,
    exact: true,
  });
}

function statusButton(page: Page, doseLabel: string) {
  return scheduleRow(page, doseLabel).getByRole("button", {
    name: `Update status of ${VACCINE}`,
    exact: true,
  });
}

function isRecommendationUpdate(request: Request) {
  return (
    request.method() === "PUT" &&
    new URL(request.url()).pathname.includes("/immunization/recommendation/")
  );
}

/** Opens the record sheet from the row of `doseLabel`. */
async function openRecordDose(page: Page, doseLabel: string) {
  await recordDoseButton(page, doseLabel).click();
  const sheet = page.getByRole("dialog", { name: "Record immunization" });
  await expect(
    sheet.getByRole("combobox", { name: "For recommendation" }),
  ).toHaveText(`${VACCINE} · ${doseLabel}`);
  await expect(
    sheet.getByRole("combobox", { name: "Vaccine", exact: true }),
  ).toHaveText(VACCINE);
  return sheet;
}

/** Picks a status in the row's Status menu. */
async function chooseForecastStatus(
  page: Page,
  doseLabel: string,
  status: string,
) {
  await statusButton(page, doseLabel).click();
  await page.getByRole("menuitemradio", { name: status, exact: true }).click();
}

test.describe("Immunization schedule", () => {
  let facilityId: string;
  let patientId: string;
  let encounterId: string;
  let tabUrl: string;

  test.beforeEach(async () => {
    facilityId = getFacilityId();
    patientId = await createTestPatient("Immunization schedule");
    encounterId = await createTestEncounter(facilityId, patientId);
    tabUrl = immunizationsTabUrl(facilityId, patientId, encounterId);
  });

  test("applies a seeded facility policy from the patient's date of birth", async ({
    page,
  }) => {
    const token = `E2E ${faker.string.alphanumeric(8)}`;
    // Offsets count from the date of birth: dose 1 was due long ago, dose 2
    // is due now, dose 3 opens in 40 days and has no due date.
    const sinceBirth = differenceInCalendarDays(
      new Date(),
      parseISO(DATE_OF_BIRTH),
    );
    const series = `${token} series`;
    const policy = await createPolicy(
      facilityId,
      {
        is_group: true,
        codes: [],
        children: [
          policyDose({
            series,
            dose_number: "1",
            series_number: "3",
            due_date: 0,
          }),
          {
            is_group: true,
            codes: [],
            children: [
              policyDose({
                series,
                dose_number: "2",
                series_number: "3",
                earliest_date: sinceBirth - 10,
                due_date: sinceBirth + 20,
              }),
              policyDose({
                series,
                dose_number: "3",
                series_number: "3",
                earliest_date: sinceBirth + 40,
              }),
            ],
          },
        ],
      },
      { name: `${token} Hepatitis B` },
    );
    const emptyPolicy = await createPolicy(
      facilityId,
      { is_group: true, codes: [], children: [] },
      { name: `${token} empty` },
    );
    // Settled recommendations: they count as existing, not as due.
    await addRecommendations(
      patientId,
      (["complete", "immune", "contraindicated"] as const).map(
        (forecast_status, index) =>
          dose(index + 1, 3, {
            series: "Earlier schedule",
            forecast_status,
            due_date: `2020-0${index + 1}-01`,
            encounter: encounterId,
          }),
      ),
    );
    const batches: Request[] = [];
    page.on("request", (request) => {
      if (new URL(request.url()).pathname === "/api/v1/batch_requests/") {
        batches.push(request);
      }
    });
    const dialog = page.getByRole("dialog", { name: "Apply policy" });
    const policySelect = dialog.getByRole("combobox", { name: "Policy" });
    const preview = dialog.getByRole("region", { name: "Schedule preview" });

    await test.step("The panel lists the existing schedule without due badges", async () => {
      await page.goto(tabUrl);
      await expect(scheduleList(page).getByRole("listitem")).toHaveCount(3);
      await expect(page.getByText(/^\d+ (due|overdue)$/)).toHaveCount(0);
    });

    await test.step("The dialog starts from the date of birth and warns about the existing schedule", async () => {
      await page.getByRole("button", { name: "Apply policy" }).click();
      await expect(dialog).toContainText(
        "Schedule a policy for this patient. Each recommendation is due on its policy offset from the start date.",
      );
      await expect(policySelect).toHaveText("Select a policy");
      await expect(dialog.getByLabel("Start date")).toHaveValue(DATE_OF_BIRTH);
      await expect(dialog.getByRole("alert")).toHaveText(
        "This patient already has 3 recommendations. Applying a policy adds to the schedule; it does not replace it.",
      );
      await expect(
        dialog.getByRole("button", { name: "Add 0 recommendations" }),
      ).toBeDisabled();
    });

    await test.step("A policy without recommendations cannot be applied", async () => {
      await policySelect.click();
      await page.getByRole("option", { name: emptyPolicy.name }).click();
      await expect(preview).toContainText(
        "This policy has no recommendations to schedule.",
      );
      await expect(
        dialog.getByRole("button", { name: "Add 0 recommendations" }),
      ).toBeDisabled();
    });

    await test.step("The preview lists each dose; Cancel adds nothing", async () => {
      await policySelect.click();
      await page.getByRole("option", { name: policy.name }).click();
      const rows = preview.getByRole("listitem");
      await expect(rows).toHaveCount(3);
      await expect(rows.nth(0)).toContainText(
        `${VACCINE} · ${series} · Dose 1 of 3`,
      );
      await expect(rows.nth(0)).toContainText(
        `Due ${displayDate(DATE_OF_BIRTH)}`,
      );
      await expect(rows.nth(1)).toContainText(
        `Due ${displayDate(dateFromToday(20))}`,
      );
      await expect(rows.nth(2)).toContainText("No due date");
      await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
      await expect(dialog).toBeHidden();
      await expect(scheduleList(page).getByRole("listitem")).toHaveCount(3);
      expect(batches).toHaveLength(0);
    });

    await test.step("Applying adds three due recommendations to this encounter", async () => {
      await page.getByRole("button", { name: "Apply policy" }).click();
      await policySelect.click();
      await page.getByRole("option", { name: policy.name }).click();
      await dialog
        .getByRole("button", { name: "Add 3 recommendations", exact: true })
        .click();
      await expectToast(page, "Immunization policy applied");
      await expect(dialog).toBeHidden();
      expect(batches).toHaveLength(1);

      const added = await listRecommendations(patientId, encounterId);
      expect(added.count).toBe(6);
      expect(
        added.results
          .filter((item) => item.series === series)
          .map((item) => [item.dose_number, item.due_date, item.is_group])
          .sort(),
      ).toEqual([
        ["1", DATE_OF_BIRTH, false],
        ["2", dateFromToday(20), false],
        ["3", null, false],
      ]);
    });

    await test.step("The schedule shows Overdue, Due and Upcoming first, then the settled rows", async () => {
      const rows = scheduleList(page).getByRole("listitem");
      await expect(rows).toHaveCount(6);
      await expect(rowBadge(rows.nth(0))).toHaveText("Overdue");
      await expect(rows.nth(0)).toContainText(`${series} · Dose 1 of 3`);
      await expect(rowBadge(rows.nth(1))).toHaveText("Due");
      await expect(rows.nth(1)).toContainText(`${series} · Dose 2 of 3`);
      await expect(rowBadge(rows.nth(2))).toHaveText("Upcoming");
      await expect(rows.nth(2)).toContainText(`${series} · Dose 3 of 3`);
      await expect(rows.nth(2)).toContainText(
        `Earliest:${displayDate(dateFromToday(40))}`,
      );
      for (const [index, status] of [
        "Complete",
        "Immune",
        "Contraindicated",
      ].entries()) {
        await expect(rowBadge(rows.nth(index + 3))).toHaveText(status);
      }
      await expect(page.getByText("1 overdue", { exact: true })).toBeVisible();
      await expect(page.getByText("1 due", { exact: true })).toBeVisible();
      await page.reload();
      await expect(rows).toHaveCount(6);
      await expect(rowBadge(rows.nth(0))).toHaveText("Overdue");
    });
  });

  test("recording a scheduled dose completes its recommendation and moves it last", async ({
    page,
  }) => {
    const [first, second] = await addRecommendations(patientId, [
      dose(1, 2, {
        earliest_date: dateFromToday(-5),
        due_date: dateFromToday(5),
        encounter: encounterId,
      }),
      dose(2, 2, {
        earliest_date: dateFromToday(25),
        due_date: dateFromToday(30),
        encounter: encounterId,
      }),
    ]);
    await page.goto(tabUrl);
    const rows = scheduleList(page).getByRole("listitem");
    await expect(rows.nth(0)).toContainText("Dose 1 of 2");
    await expect(rowBadge(rows.nth(0))).toHaveText("Due");
    await expect(page.getByText("1 due", { exact: true })).toBeVisible();

    await test.step("The sheet opens for the recommendation, ready to complete it", async () => {
      const sheet = await openRecordDose(page, "Dose 1 of 2");
      await expect(
        sheet.getByRole("checkbox", {
          name: "Mark the recommendation as complete",
        }),
      ).toBeChecked();
      await sheet.getByRole("spinbutton", { name: "Dose" }).fill("0.5");
      await sheet.getByRole("button", { name: "Save immunization" }).click();
      await expectToast(page, "Immunization recorded");
      await expect(sheet).toBeHidden();
    });

    await test.step("The dose is administered and the recommendation is Complete, last and without Record dose", async () => {
      const record = administeredList(page).getByRole("listitem", {
        name: VACCINE,
      });
      await expect(rowBadge(record)).toHaveText("Completed");
      await expect(record).toContainText("0.5 milliliter");
      await expect(rows.nth(1)).toContainText("Dose 1 of 2");
      await expect(rowBadge(rows.nth(1))).toHaveText("Complete");
      await expect(recordDoseButton(page, "Dose 1 of 2")).toHaveCount(0);
      await expect(rowBadge(rows.nth(0))).toHaveText("Upcoming");
      await expect(recordDoseButton(page, "Dose 2 of 2")).toBeVisible();
      await expect(page.getByText("1 due", { exact: true })).toHaveCount(0);
    });

    await test.step("The record is linked and the change persists", async () => {
      const records = await listRecords(patientId);
      expect(records.results).toHaveLength(1);
      expect(records.results[0].recommendation).toBe(first.id);
      expect(
        (await getRecommendation(patientId, first.id)).forecast_status,
      ).toBe("complete");
      expect(
        (await getRecommendation(patientId, second.id)).forecast_status,
      ).toBe("due");
      await page.reload();
      await expect(rowBadge(scheduleRow(page, "Dose 1 of 2"))).toHaveText(
        "Complete",
      );
      await expect(recordDoseButton(page, "Dose 1 of 2")).toHaveCount(0);
    });
  });

  test("unchecking complete or recording Not given leaves the recommendation due", async ({
    page,
  }) => {
    const [due] = await addRecommendations(patientId, [
      dose(1, 1, {
        earliest_date: dateFromToday(-5),
        due_date: dateFromToday(5),
        encounter: encounterId,
      }),
    ]);
    await page.goto(tabUrl);
    const row = scheduleRow(page, "Dose 1 of 1");
    await expect(rowBadge(row)).toHaveText("Due");

    await test.step("A completed dose without the box leaves it Due", async () => {
      const sheet = await openRecordDose(page, "Dose 1 of 1");
      await sheet
        .getByRole("checkbox", { name: "Mark the recommendation as complete" })
        .uncheck();
      await sheet.getByRole("button", { name: "Save immunization" }).click();
      await expectAndDismissToast(page, "Immunization recorded");
      await expect(sheet).toBeHidden();
      await expect(
        administeredList(page).getByRole("listitem", { name: VACCINE }),
      ).toHaveCount(1);
      await expect(rowBadge(row)).toHaveText("Due");
      await expect(recordDoseButton(page, "Dose 1 of 1")).toBeVisible();
    });

    await test.step("A dose that was not given hides the box and leaves it Due", async () => {
      const sheet = await openRecordDose(page, "Dose 1 of 1");
      await sheet.getByRole("combobox", { name: "Status" }).click();
      await page
        .getByRole("option", { name: "Not given", exact: true })
        .click();
      await expect(
        sheet.getByRole("checkbox", {
          name: "Mark the recommendation as complete",
        }),
      ).toHaveCount(0);
      await sheet.getByRole("combobox", { name: "Reason not given" }).click();
      await page
        .getByRole("option", { name: "Patient objection", exact: true })
        .click();
      await sheet.getByRole("button", { name: "Save immunization" }).click();
      await expectToast(page, "Immunization recorded");
      await expect(sheet).toBeHidden();
      const records = administeredList(page).getByRole("listitem", {
        name: VACCINE,
      });
      await expect(records).toHaveCount(2);
      await expect(
        records.filter({ hasText: "Not given: Patient objection" }),
      ).toHaveCount(1);
      await expect(rowBadge(row)).toHaveText("Due");
      await expect(recordDoseButton(page, "Dose 1 of 1")).toBeVisible();
    });

    await test.step("Both records link the recommendation, which stays due", async () => {
      const records = await listRecords(patientId);
      expect(
        records.results.map((record) => [record.status, record.recommendation]),
      ).toEqual(
        expect.arrayContaining([
          ["completed", due.id],
          ["not_done", due.id],
        ]),
      );
      expect((await getRecommendation(patientId, due.id)).forecast_status).toBe(
        "due",
      );
    });
  });

  test("changes a recommendation's forecast status from the Status menu", async ({
    page,
  }) => {
    const [due] = await addRecommendations(patientId, [
      dose(1, 3, {
        earliest_date: dateFromToday(-5),
        due_date: dateFromToday(10),
        encounter: encounterId,
      }),
      dose(2, 3, {
        due_date: dateFromToday(-30),
        encounter: encounterId,
      }),
    ]);
    const updates: Request[] = [];
    page.on("request", (request) => {
      if (isRecommendationUpdate(request)) updates.push(request);
    });
    await page.goto(tabUrl);
    const row = scheduleRow(page, "Dose 1 of 3");
    await expect(rowBadge(row)).toHaveText("Due");
    await expect(page.getByText("1 due", { exact: true })).toBeVisible();
    await expect(page.getByText("1 overdue", { exact: true })).toBeVisible();

    await test.step("The menu offers the stored statuses with Due marked", async () => {
      await statusButton(page, "Dose 1 of 3").click();
      const menu = page.getByRole("menu");
      await expect(menu).toContainText("Forecast status");
      await expect(menu.getByRole("menuitemradio")).toHaveText([
        "Due",
        "Complete",
        "Immune",
        "Contraindicated",
      ]);
      await expect(
        menu.getByRole("menuitemradio", { name: "Due", exact: true }),
      ).toBeChecked();
      await menu
        .getByRole("menuitemradio", { name: "Immune", exact: true })
        .click();
      await expectAndDismissToast(page, "Recommendation updated");
    });

    await test.step("Immune moves the row last, without Record dose, and leaves the due count", async () => {
      await expect(rowBadge(row)).toHaveText("Immune");
      await expect(recordDoseButton(page, "Dose 1 of 3")).toHaveCount(0);
      await expect(
        scheduleList(page).getByRole("listitem").last(),
      ).toContainText("Dose 1 of 3");
      await expect(page.getByText("1 due", { exact: true })).toHaveCount(0);
      await expect(page.getByText("1 overdue", { exact: true })).toBeVisible();
      expect(updates).toHaveLength(1);
      expect(updates[0].postDataJSON()).toMatchObject({
        forecast_status: "immune",
        series: "Hepatitis B",
        dose_number: "1",
        due_date: dateFromToday(10),
      });
    });

    await test.step("Choosing the current status sends nothing", async () => {
      await statusButton(page, "Dose 1 of 3").click();
      const current = page.getByRole("menuitemradio", {
        name: "Immune",
        exact: true,
      });
      await expect(current).toBeChecked();
      await current.click();
      await expect(page.getByRole("menu")).toBeHidden();
      await expect(rowBadge(row)).toHaveText("Immune");
      expect(updates).toHaveLength(1);
    });

    await test.step("The clinical history shows the same status, read only", async () => {
      await page.goto(immunizationHistoryUrl(facilityId, patientId));
      await expect(rowBadge(scheduleRow(page, "Dose 1 of 3"))).toHaveText(
        "Immune",
      );
      await expect(
        scheduleList(page).getByRole("button", { name: /^Update status of / }),
      ).toHaveCount(0);
    });

    await test.step("Back to Due restores Record dose and the due count", async () => {
      await page.goto(tabUrl);
      await chooseForecastStatus(page, "Dose 1 of 3", "Due");
      await expectToast(page, "Recommendation updated");
      await expect(rowBadge(row)).toHaveText("Due");
      await expect(recordDoseButton(page, "Dose 1 of 3")).toBeVisible();
      await expect(page.getByText("1 due", { exact: true })).toBeVisible();
      expect((await getRecommendation(patientId, due.id)).forecast_status).toBe(
        "due",
      );
    });
  });
});

test.describe("Immunization schedule from a closed encounter", () => {
  let facilityId: string;
  let patientId: string;
  let openEncounterId: string;
  let recommendation: ImmunizationRecommendationRead;

  test.beforeEach(async () => {
    facilityId = getFacilityId();
    patientId = await createTestPatient("Immunization closed policy");
    // The policy was applied in an encounter that is now closed; the user
    // works in a later, open encounter of the same patient.
    const closedEncounterId = await createTestEncounter(facilityId, patientId);
    [recommendation] = await addRecommendations(patientId, [
      dose(1, 2, {
        earliest_date: dateFromToday(-5),
        due_date: dateFromToday(5),
        encounter: closedEncounterId,
      }),
    ]);
    await setEncounterStatus(closedEncounterId, "completed");
    openEncounterId = await createTestEncounter(facilityId, patientId);
  });

  test("a dose for a recommendation from a closed encounter is saved but the recommendation stays due", async ({
    page,
  }) => {
    const sheet =
      await test.step("Open Record dose for the recommendation", async () => {
        await page.goto(
          immunizationsTabUrl(facilityId, patientId, openEncounterId),
        );
        return openRecordDose(page, "Dose 1 of 2");
      });

    await test.step("Record the dose with Mark the recommendation as complete", async () => {
      await expect(
        sheet.getByRole("checkbox", {
          name: "Mark the recommendation as complete",
        }),
      ).toBeChecked();
      await sheet.getByRole("button", { name: "Save immunization" }).click();

      await expectToast(
        page,
        "The immunization was recorded, but its recommendation could not be marked complete.",
      );
      await expectToast(page, "Access denied to immunization recommendations");
      await expectToast(page, "Immunization recorded");
      await expect(sheet).toBeHidden();
      await expect(
        rowBadge(
          administeredList(page).getByRole("listitem", { name: VACCINE }),
        ),
      ).toHaveText("Completed");
    });

    await test.step("The recommendation stays due", async () => {
      await expect(rowBadge(scheduleRow(page, "Dose 1 of 2"))).toHaveText(
        "Due",
      );
      await expect(recordDoseButton(page, "Dose 1 of 2")).toBeVisible();

      const records = await listRecords(patientId);
      expect(records.results.map((record) => record.recommendation)).toEqual([
        recommendation.id,
      ]);
      expect(
        (await getRecommendation(patientId, recommendation.id)).forecast_status,
      ).toBe("due");
    });
  });

  test("a status change on a recommendation from a closed encounter is refused", async ({
    page,
  }) => {
    await test.step("Choosing Immune is refused", async () => {
      await page.goto(
        immunizationsTabUrl(facilityId, patientId, openEncounterId),
      );
      await chooseForecastStatus(page, "Dose 1 of 2", "Immune");
      await expectToast(page, "Access denied to immunization recommendations");
      await expect(page.getByText("Recommendation updated")).toHaveCount(0);
      await expect(rowBadge(scheduleRow(page, "Dose 1 of 2"))).toHaveText(
        "Due",
      );
    });

    await test.step("After a reload the recommendation is still due", async () => {
      await page.reload();
      await expect(rowBadge(scheduleRow(page, "Dose 1 of 2"))).toHaveText(
        "Due",
      );
      expect(
        (await getRecommendation(patientId, recommendation.id)).forecast_status,
      ).toBe("due");
    });
  });
});
