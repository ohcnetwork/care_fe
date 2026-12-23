import { expect, type Locator, type Page, test } from "@playwright/test";
import { format, subDays } from "date-fns";
import {
  createTestEncounter,
  setEncounterStatus,
} from "tests/helper/encounter";
import { createDepartment } from "tests/helper/facilitySeed";
import {
  addRecommendations,
  createRecord,
  TEST_VACCINE,
} from "tests/helper/immunization";
import {
  administeredList,
  dateFromToday,
  immunizationHistoryUrl,
  immunizationsTabUrl,
  MEASLES_VACCINE,
  pickCode,
  ROUTE_INTRAMUSCULAR,
  rowBadge,
  scheduleRow,
  SITE_DELTOID,
  SITE_LEFT_DELTOID_DISPLAY,
  VACCINE_DISPLAY,
} from "tests/helper/immunizationUi";
import { createTestPatient } from "tests/helper/patient";
import {
  apiRequest,
  createRoleUser,
  newSignedInPage,
  setFacilityOrganizationRole,
} from "tests/helper/roleUser";
import { expectAndDismissToast, expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

import type { ImmunizationRead } from "../../../../src/types/emr/immunization/immunization";
import type { ImmunizationRecommendationRead } from "../../../../src/types/emr/immunizationRecommendation/immunizationRecommendation";

/**
 * Immunization records against the real API: recording, correcting, the
 * closed-encounter limits and the roles that may only read. Unless a
 * describe says otherwise the user is care-nurse (Nurse in the facility's
 * root organization). Each test has its own patient.
 */
test.use({ storageState: "tests/.auth/nurse.json" });

const HEP_B = VACCINE_DISPLAY.hepatitisB;
const MEASLES = VACCINE_DISPLAY.measles;

/** Every write control the panel can show for these rows. */
const WRITE_CONTROLS = [
  "Apply policy",
  "Record immunization",
  `Record dose of ${HEP_B}`,
  `Update status of ${HEP_B}`,
  `Edit ${HEP_B}`,
];

type RecordRead = ImmunizationRead & { recommendation: string | null };

function listRecords(patientId: string) {
  return apiRequest<{ count: number; results: RecordRead[] }>(
    `/api/v1/patient/${patientId}/immunization/record/?limit=100`,
  );
}

function getRecord(patientId: string, id: string) {
  return apiRequest<RecordRead>(
    `/api/v1/patient/${patientId}/immunization/record/${id}/`,
  );
}

function getRecommendation(patientId: string, id: string) {
  return apiRequest<ImmunizationRecommendationRead>(
    `/api/v1/patient/${patientId}/immunization/recommendation/${id}/`,
  );
}

function recordRow(page: Page, vaccine: string) {
  return administeredList(page).getByRole("listitem", {
    name: vaccine,
    exact: true,
  });
}

async function expectNoWriteControls(page: Page) {
  for (const name of WRITE_CONTROLS) {
    await expect(page.getByRole("button", { name, exact: true })).toHaveCount(
      0,
    );
  }
}

async function chooseOption(page: Page, combobox: Locator, option: string) {
  await combobox.click();
  await page.getByRole("option", { name: option, exact: true }).click();
}

async function openRecordSheet(page: Page) {
  await page
    .getByRole("button", { name: "Record immunization", exact: true })
    .click();
  const sheet = page.getByRole("dialog", { name: "Record immunization" });
  await expect(sheet).toContainText(
    "Record a vaccine given in this encounter, a historical dose, or a dose that was not given.",
  );
  return sheet;
}

async function openEditSheet(page: Page, vaccine: string) {
  await recordRow(page, vaccine)
    .getByRole("button", { name: `Edit ${vaccine}`, exact: true })
    .click();
  const sheet = page.getByRole("dialog", { name: "Edit immunization" });
  await expect(sheet).toContainText(
    "Correct this record, or mark it as entered in error.",
  );
  return sheet;
}

test.describe("Record an immunization", () => {
  let facilityId: string;
  let patientId: string;
  let encounterId: string;

  test.beforeEach(async () => {
    facilityId = getFacilityId();
    patientId = await createTestPatient("Immunization records");
    encounterId = await createTestEncounter(facilityId, patientId);
  });

  test("records a reported, subpotent dose with a note and validates the date and dose", async ({
    page,
  }) => {
    await createRecord(patientId, encounterId, {
      code: MEASLES_VACCINE,
      occurrence: "2024-01-10T09:30:00Z",
    });
    await page.goto(immunizationsTabUrl(facilityId, patientId, encounterId));
    await expect(recordRow(page, MEASLES)).toBeVisible();
    const sheet = await openRecordSheet(page);
    const save = sheet.getByRole("button", { name: "Save immunization" });
    const occurrence = sheet.getByLabel("Administered on", { exact: true });
    const doseField = sheet.getByRole("spinbutton", { name: "Dose" });
    const note = "Card shown by the parent; dose given at a private clinic";
    const subpotentReason = "Vaccine stored above 8°C";

    await test.step("The vaccine is required; there is no recommendation to link", async () => {
      await expect(
        sheet.getByRole("combobox", { name: "For recommendation" }),
      ).toHaveCount(0);
      await save.click();
      await expect(
        sheet.getByText("Select the vaccine.", { exact: true }),
      ).toBeVisible();
      await pickCode(
        page,
        sheet.getByRole("combobox", { name: "Vaccine", exact: true }),
        HEP_B,
      );
      await expect(
        sheet.getByText("Select the vaccine.", { exact: true }),
      ).toBeHidden();
    });

    await test.step("The dose must be above zero and the date is required, not in the future", async () => {
      await doseField.fill("0");
      await occurrence.fill("");
      await save.click();
      await expect(
        sheet.getByText("Enter a dose greater than zero.", { exact: true }),
      ).toBeVisible();
      await expect(
        sheet.getByText("This field is required", { exact: true }),
      ).toBeVisible();
      await occurrence.fill("2099-01-01T10:00");
      await save.click();
      await expect(
        sheet.getByText("The date cannot be in the future.", { exact: true }),
      ).toBeVisible();
      await expect(sheet).toBeVisible();
    });

    await test.step("A historical record hides Administered by and Location", async () => {
      await occurrence.fill(
        format(subDays(new Date(), 1), "yyyy-MM-dd'T'09:30"),
      );
      await doseField.fill("0.5");
      await expect(
        sheet.getByText("Administered by", { exact: true }),
      ).toBeVisible();
      await expect(sheet.getByText("Location", { exact: true })).toBeVisible();
      await sheet.getByRole("checkbox", { name: "Historical record" }).check();
      await expect(
        sheet.getByText("Administered by", { exact: true }),
      ).toBeHidden();
      await expect(sheet.getByText("Location", { exact: true })).toBeHidden();
    });

    await test.step("Fill the route, site, subpotent reason and note", async () => {
      await pickCode(
        page,
        sheet.getByRole("combobox", { name: "Route", exact: true }),
        ROUTE_INTRAMUSCULAR.display,
      );
      await pickCode(
        page,
        sheet.getByRole("combobox", { name: "Site", exact: true }),
        SITE_DELTOID.display,
      );
      await expect(
        sheet.getByRole("textbox", { name: "Subpotent reason" }),
      ).toHaveCount(0);
      await sheet
        .getByRole("checkbox", {
          name: "Subpotent dose (may need to be repeated)",
        })
        .check();
      await sheet
        .getByRole("textbox", { name: "Subpotent reason" })
        .fill(subpotentReason);
      await sheet.getByRole("textbox", { name: "Note" }).fill(note);
    });

    await test.step("Save lists the reported dose first, newest first", async () => {
      await save.click();
      await expectToast(page, "Immunization recorded");
      await expect(sheet).toBeHidden();
      const rows = administeredList(page).getByRole("listitem");
      await expect(rows).toHaveCount(2);
      await expect(rows.nth(0)).toHaveAccessibleName(HEP_B);
      await expect(rows.nth(1)).toHaveAccessibleName(MEASLES);
      const row = recordRow(page, HEP_B);
      await expect(rowBadge(row)).toHaveText("Completed");
      await expect(row.getByText("Reported", { exact: true })).toBeVisible();
      await expect(row.getByText("Subpotent", { exact: true })).toBeVisible();
      await expect(row).toContainText(
        `0.5 milliliter · ${ROUTE_INTRAMUSCULAR.display} · ${SITE_DELTOID.display}`,
      );
      await expect(row).toContainText(subpotentReason);
      await expect(row).toContainText(note);
    });

    await test.step("The record persists as reported, without who gave it", async () => {
      await page.reload();
      await expect(
        recordRow(page, HEP_B).getByText("Reported", { exact: true }),
      ).toBeVisible();
      const saved = (await listRecords(patientId)).results.find(
        (record) => record.code.code === TEST_VACCINE.code,
      );
      expect(saved).toMatchObject({
        status: "completed",
        primary_source: false,
        is_subpotent: true,
        subpotent_reason: subpotentReason,
        note,
        administered_by: null,
        dose_quantity: { value: "0.5" },
      });
    });
  });

  test("records a dose that was not given with its reason", async ({
    page,
  }) => {
    await page.goto(immunizationsTabUrl(facilityId, patientId, encounterId));
    await expect(
      page.getByText("No immunizations recorded", { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByText("Doses given, reported, or not given will appear here.", {
        exact: true,
      }),
    ).toBeVisible();
    const sheet = await openRecordSheet(page);
    await pickCode(
      page,
      sheet.getByRole("combobox", { name: "Vaccine", exact: true }),
      HEP_B,
    );
    await chooseOption(
      page,
      sheet.getByRole("combobox", { name: "Status" }),
      "Not given",
    );

    await test.step("Not given asks for a date and a reason, without administration details", async () => {
      await expect(sheet.getByLabel("Date", { exact: true })).toBeVisible();
      await expect(
        sheet.getByLabel("Administered on", { exact: true }),
      ).toHaveCount(0);
      await expect(
        sheet.getByRole("region", { name: "Administration details" }),
      ).toHaveCount(0);
      await sheet.getByRole("button", { name: "Save immunization" }).click();
      await expect(
        sheet.getByText("Select why the immunization was not given.", {
          exact: true,
        }),
      ).toBeVisible();
    });

    await test.step("Save lists the dose as not given with the reason", async () => {
      await chooseOption(
        page,
        sheet.getByRole("combobox", { name: "Reason not given" }),
        "Patient objection",
      );
      await sheet.getByRole("button", { name: "Save immunization" }).click();
      await expectToast(page, "Immunization recorded");
      await expect(sheet).toBeHidden();
      const row = recordRow(page, HEP_B);
      await expect(rowBadge(row)).toHaveText("Not given");
      await expect(row).toContainText("Not given: Patient objection");
      await expect(row).not.toContainText("milliliter");
      const [saved] = (await listRecords(patientId)).results;
      expect(saved).toMatchObject({ status: "not_done", reason: "PATOBJ" });
      expect(saved.dose_quantity ?? null).toBeNull();
    });
  });

  test("corrects a record and marks another as entered in error", async ({
    page,
  }) => {
    const [completed] = await addRecommendations(patientId, [
      {
        series: "Hepatitis B",
        dose_number: "1",
        series_number: "1",
        due_date: dateFromToday(-10),
        forecast_status: "complete",
        encounter: encounterId,
      },
    ]);
    const linked = await createRecord(patientId, encounterId, {
      occurrence: subDays(new Date(), 2).toISOString(),
      recommendation: completed.id,
    });
    const other = await createRecord(patientId, encounterId, {
      code: MEASLES_VACCINE,
      occurrence: subDays(new Date(), 1).toISOString(),
      route: ROUTE_INTRAMUSCULAR,
      site: SITE_DELTOID,
    });
    await page.goto(immunizationsTabUrl(facilityId, patientId, encounterId));

    await test.step("Edit opens the saved values with the vaccine locked", async () => {
      const sheet = await openEditSheet(page, MEASLES);
      const vaccine = sheet.getByRole("combobox", {
        name: "Vaccine",
        exact: true,
      });
      await expect(vaccine).toHaveText(MEASLES);
      await expect(vaccine).toBeDisabled();
      await expect(
        sheet.getByRole("combobox", { name: "Site", exact: true }),
      ).toHaveText(SITE_DELTOID.display);
      await expect(
        sheet.getByRole("combobox", { name: "For recommendation" }),
      ).toHaveCount(0);
      await expect(
        sheet.getByText("Administered by", { exact: true }),
      ).toHaveCount(0);
      await sheet.getByRole("combobox", { name: "Status" }).click();
      await expect(page.getByRole("option")).toHaveText([
        "Completed",
        "Not given",
        "Draft",
        "Entered in error",
      ]);
      await page
        .getByRole("option", { name: "Completed", exact: true })
        .click();
    });

    await test.step("A site change is saved", async () => {
      const sheet = page.getByRole("dialog", { name: "Edit immunization" });
      await pickCode(
        page,
        sheet.getByRole("combobox", { name: "Site", exact: true }),
        SITE_LEFT_DELTOID_DISPLAY,
      );
      await sheet.getByRole("button", { name: "Save", exact: true }).click();
      await expectAndDismissToast(page, "Immunization updated");
      await expect(sheet).toBeHidden();
      await expect(recordRow(page, MEASLES)).toContainText(
        `${ROUTE_INTRAMUSCULAR.display} · ${SITE_LEFT_DELTOID_DISPLAY}`,
      );
    });

    await test.step("Entered in error fades and strikes the record and removes Edit", async () => {
      const sheet = await openEditSheet(page, HEP_B);
      await chooseOption(
        page,
        sheet.getByRole("combobox", { name: "Status" }),
        "Entered in error",
      );
      await sheet.getByRole("button", { name: "Save", exact: true }).click();
      await expectToast(page, "Immunization updated");
      await expect(sheet).toBeHidden();
      const row = recordRow(page, HEP_B);
      await expect(rowBadge(row)).toHaveText("Entered in error");
      await expect(row.getByText(HEP_B, { exact: true })).toHaveCSS(
        "text-decoration-line",
        "line-through",
      );
      await expect(
        row.getByRole("button", { name: `Edit ${HEP_B}`, exact: true }),
      ).toHaveCount(0);
      await expect(
        recordRow(page, MEASLES).getByRole("button", {
          name: `Edit ${MEASLES}`,
          exact: true,
        }),
      ).toBeVisible();
    });

    await test.step("The completed recommendation stays Complete, also after a reload", async () => {
      await page.reload();
      await expect(rowBadge(recordRow(page, HEP_B))).toHaveText(
        "Entered in error",
      );
      await expect(rowBadge(scheduleRow(page, "Dose 1 of 1"))).toHaveText(
        "Complete",
      );
      expect((await getRecord(patientId, linked.id)).status).toBe(
        "entered_in_error",
      );
      expect((await getRecord(patientId, other.id)).site?.display).toBe(
        SITE_LEFT_DELTOID_DISPLAY,
      );
      expect(
        (await getRecommendation(patientId, completed.id)).forecast_status,
      ).toBe("complete");
    });
  });
});

test.describe("Immunizations of a closed encounter", () => {
  let facilityId: string;
  let patientId: string;
  let closedEncounterId: string;
  let openEncounterId: string;
  let record: ImmunizationRead;

  test.beforeEach(async () => {
    facilityId = getFacilityId();
    patientId = await createTestPatient("Immunization closed encounter");
    closedEncounterId = await createTestEncounter(facilityId, patientId);
    await addRecommendations(patientId, [
      {
        series: "Hepatitis B",
        dose_number: "2",
        series_number: "2",
        earliest_date: dateFromToday(-5),
        due_date: dateFromToday(5),
        encounter: closedEncounterId,
      },
    ]);
    record = await createRecord(patientId, closedEncounterId, {
      occurrence: subDays(new Date(), 1).toISOString(),
      site: SITE_DELTOID,
    });
    await setEncounterStatus(closedEncounterId, "completed");
    openEncounterId = await createTestEncounter(facilityId, patientId);
  });

  test("a closed encounter shows the panel without any immunization action", async ({
    page,
  }) => {
    await test.step("The closed encounter's own tab is read only", async () => {
      await page.goto(
        immunizationsTabUrl(facilityId, patientId, closedEncounterId),
      );
      await expect(rowBadge(scheduleRow(page, "Dose 2 of 2"))).toHaveText(
        "Due",
      );
      await expect(rowBadge(recordRow(page, HEP_B))).toHaveText("Completed");
      await expectNoWriteControls(page);
    });

    await test.step("Selecting the past encounter from an open one is read only too", async () => {
      await page.goto(
        `${immunizationsTabUrl(facilityId, patientId, openEncounterId)}?selectedEncounter=${closedEncounterId}`,
      );
      await expect(rowBadge(scheduleRow(page, "Dose 2 of 2"))).toHaveText(
        "Due",
      );
      await expect(rowBadge(recordRow(page, HEP_B))).toHaveText("Completed");
      await expectNoWriteControls(page);
    });

    await test.step("The open encounter offers every action", async () => {
      await page.goto(
        immunizationsTabUrl(facilityId, patientId, openEncounterId),
      );
      await expect(rowBadge(recordRow(page, HEP_B))).toHaveText("Completed");
      for (const name of WRITE_CONTROLS) {
        await expect(
          page.getByRole("button", { name, exact: true }),
        ).toBeVisible();
      }
    });
  });

  test("correcting a record from a closed encounter is refused and the sheet stays open", async ({
    page,
  }) => {
    const note = "Corrected after the encounter closed";

    const sheet = await test.step("Open the record's edit sheet", async () => {
      await page.goto(
        immunizationsTabUrl(facilityId, patientId, openEncounterId),
      );
      return openEditSheet(page, HEP_B);
    });

    await test.step("Saving the correction is refused and the sheet stays open", async () => {
      await sheet.getByRole("textbox", { name: "Note" }).fill(note);
      await sheet.getByRole("button", { name: "Save", exact: true }).click();

      await expectToast(
        page,
        "You do not have permission to update immunizations",
      );
      await expect(page.getByText("Immunization updated")).toHaveCount(0);
      await expect(sheet).toBeVisible();
      await expect(sheet.getByRole("textbox", { name: "Note" })).toHaveValue(
        note,
      );
    });

    await test.step("After Cancel and a reload the record is unchanged", async () => {
      await sheet.getByRole("button", { name: "Cancel", exact: true }).click();
      await expect(sheet).toBeHidden();
      await page.reload();
      await expect(recordRow(page, HEP_B)).not.toContainText(note);
      expect((await getRecord(patientId, record.id)).note ?? null).toBeNull();
    });
  });
});

test.describe("Immunizations for limited roles", () => {
  test.describe("as Staff", () => {
    test.use({ storageState: "tests/.auth/staff.json" });

    test("staff can view but not change immunizations", async ({ page }) => {
      const facilityId = getFacilityId();
      const patientId = await createTestPatient("Immunization staff");
      const encounterId = await createTestEncounter(facilityId, patientId);
      await addRecommendations(patientId, [
        {
          series: "Hepatitis B",
          dose_number: "1",
          series_number: "2",
          due_date: dateFromToday(-20),
          encounter: encounterId,
        },
      ]);
      await createRecord(patientId, encounterId, { note: "Given at birth" });

      await test.step("The encounter's tab shows the immunizations read only", async () => {
        await page.goto(
          immunizationsTabUrl(facilityId, patientId, encounterId),
        );
        await expect(rowBadge(scheduleRow(page, "Dose 1 of 2"))).toHaveText(
          "Overdue",
        );
        await expect(
          page.getByText("1 overdue", { exact: true }),
        ).toBeVisible();
        await expect(recordRow(page, HEP_B)).toContainText("Given at birth");
        await expectNoWriteControls(page);
      });

      await test.step("The clinical history shows them read only", async () => {
        await page.goto(immunizationHistoryUrl(facilityId, patientId));
        await expect(rowBadge(scheduleRow(page, "Dose 1 of 2"))).toHaveText(
          "Overdue",
        );
        await expect(recordRow(page, HEP_B)).toContainText("Given at birth");
        await expectNoWriteControls(page);
      });
    });
  });

  test("a write role outside the encounter shows the actions but every write is refused", async ({
    browser,
    request,
  }) => {
    const facilityId = getFacilityId();
    const patientId = await createTestPatient("Immunization outside role");
    const encounterId = await createTestEncounter(facilityId, patientId);
    const [due] = await addRecommendations(patientId, [
      {
        series: "Hepatitis B",
        dose_number: "1",
        series_number: "1",
        earliest_date: dateFromToday(-5),
        due_date: dateFromToday(5),
        encounter: encounterId,
      },
    ]);
    // Staff in Administration reads the patient and the encounter; Nurse in
    // a department the encounter does not belong to gives the facility-wide
    // immunization write permissions the panel checks, but none in this
    // encounter.
    const user = await createRoleUser({ role: "Staff" });
    const department = await createDepartment(request, facilityId);
    await setFacilityOrganizationRole({
      userId: user.id,
      role: "Nurse",
      organizationId: department.id,
    });
    const { context, page } = await newSignedInPage(browser, user);
    try {
      await page.goto(immunizationsTabUrl(facilityId, patientId, encounterId));
      await expect(rowBadge(scheduleRow(page, "Dose 1 of 1"))).toHaveText(
        "Due",
      );

      await test.step("Recording is refused and the sheet stays open", async () => {
        const sheet = await openRecordSheet(page);
        await pickCode(
          page,
          sheet.getByRole("combobox", { name: "Vaccine", exact: true }),
          HEP_B,
        );
        await sheet.getByRole("button", { name: "Save immunization" }).click();
        await expectAndDismissToast(
          page,
          "You do not have permission to create immunizations",
        );
        await expect(sheet).toBeVisible();
        await sheet
          .getByRole("button", { name: "Cancel", exact: true })
          .click();
        await expect(
          page.getByText("No immunizations recorded", { exact: true }),
        ).toBeVisible();
      });

      await test.step("A status change is refused", async () => {
        await scheduleRow(page, "Dose 1 of 1")
          .getByRole("button", {
            name: `Update status of ${HEP_B}`,
            exact: true,
          })
          .click();
        await page
          .getByRole("menuitemradio", { name: "Immune", exact: true })
          .click();
        await expectToast(
          page,
          "Access denied to immunization recommendations",
        );
        await expect(rowBadge(scheduleRow(page, "Dose 1 of 1"))).toHaveText(
          "Due",
        );
      });

      await test.step("Nothing was saved", async () => {
        await page.reload();
        await expect(
          page.getByText("No immunizations recorded", { exact: true }),
        ).toBeVisible();
        await expect(rowBadge(scheduleRow(page, "Dose 1 of 1"))).toHaveText(
          "Due",
        );
        expect((await listRecords(patientId)).count).toBe(0);
        expect(
          (await getRecommendation(patientId, due.id)).forecast_status,
        ).toBe("due");
      });
    } finally {
      await context.close();
    }
  });
});
