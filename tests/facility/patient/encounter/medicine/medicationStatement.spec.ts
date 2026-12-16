import { faker } from "@faker-js/faker";
import {
  type Browser,
  expect,
  type Locator,
  type Page,
  test,
} from "@playwright/test";
import { apiList, apiRequest } from "tests/helper/api";
import {
  createTestEncounter,
  setEncounterStatus,
} from "tests/helper/encounter";
import { createStatementViaApi } from "tests/helper/medication";
import { applyOptionFilter } from "tests/helper/multiFilter";
import {
  createQuestionnaireEncounter,
  submitAndExpectSuccess,
} from "tests/helper/questionnaire";
import { getFacilityId } from "tests/support/facilityId";

import { MEDICINES } from "./administrationHelpers";

test.use({ storageState: "tests/.auth/user.json" });

interface StatementRead {
  id: string;
  status: string;
  medication: { code: string; display: string };
  dosage_text?: string;
  information_source: string;
  reason?: string;
  note?: string;
  effective_period?: { start?: string; end?: string };
}

/** `dd/MM/yyyy`, as the Statements list and the date fields show a date. */
function ddmmyyyy(date: Date) {
  return [date.getDate(), date.getMonth() + 1]
    .map((part) => String(part).padStart(2, "0"))
    .concat(String(date.getFullYear()))
    .join("/");
}

// One reference day, so the dates a test seeds and the dates it expects agree
// even when the run crosses midnight.
const today = new Date();

function daysAgo(days: number) {
  const date = new Date(today);
  date.setDate(date.getDate() - days);
  date.setHours(9, 0, 0, 0);
  return date;
}

test.describe("Medication statements", () => {
  let facilityId: string;
  let patientId: string;
  let encounterId: string;
  let encounterUrl: string;

  test.beforeEach(async () => {
    facilityId = getFacilityId();
    ({ patientId, encounterId } =
      await createQuestionnaireEncounter(facilityId));
    encounterUrl = `/facility/${facilityId}/patient/${patientId}/encounter/${encounterId}`;
  });

  async function listStatements(): Promise<StatementRead[]> {
    return apiList<StatementRead>(
      `/api/v1/patient/${patientId}/medication/statement/?limit=100`,
    );
  }

  function seed(
    medication: (typeof MEDICINES)[keyof typeof MEDICINES],
    options: Partial<Parameters<typeof createStatementViaApi>[0]> = {},
  ) {
    return createStatementViaApi({
      patientId,
      encounterId,
      medication,
      dosageText: "1 tablet daily",
      effectivePeriod: { start: daysAgo(10).toISOString() },
      ...options,
    });
  }

  /** Opens the encounter's Medications tab on the Statements sub-tab. */
  async function openStatements(page: Page) {
    await page.goto(`${encounterUrl}/medicines`);
    await page.getByRole("tab", { name: "Statements", exact: true }).click();
    return page.getByRole("tabpanel", { name: "Statements" });
  }

  /** The row of a medicine in the Statements list. */
  function statementRow(panel: Locator, name: string) {
    return panel.getByRole("row").filter({ hasText: name });
  }

  /** The form's row for a medicine (its number and name head the row). */
  function formRow(page: Page, name: string) {
    return page
      .getByRole("heading", { name: new RegExp(`^\\d+\\. ${name}$`) })
      .locator("xpath=ancestor::div[contains(@class, 'grid-cols-1')][1]");
  }

  /**
   * A row's status badge. The row also holds a status select for narrow
   * screens, hidden on desktop, so only the visible text counts.
   */
  function rowStatus(row: Locator, status: string) {
    return row.getByText(status, { exact: true }).filter({ visible: true });
  }

  async function addMedicine(page: Page, name: string) {
    await page
      .getByRole("combobox")
      .filter({ hasText: /Add (another )?Medication/ })
      .click();
    await page.keyboard.type(name);
    await page.getByRole("option", { name, exact: true }).click();
    await expect(
      page.getByRole("heading", { name: new RegExp(`^\\d+\\. ${name}$`) }),
    ).toBeVisible();
  }

  async function fillDosage(row: Locator, page: Page, dosage: string) {
    await row.getByRole("combobox").filter({ hasText: "eg. 1-0-1" }).click();
    await page
      .getByPlaceholder("Type eg. 1-0-1, or how the medicine is taken")
      .fill(dosage);
    await page.keyboard.press("Enter");
    await expect(
      row.getByRole("combobox").filter({ hasText: dosage }),
    ).toBeVisible();
  }

  async function pickPeriod(
    row: Locator,
    page: Page,
    { start, end }: { start?: Date; end?: Date },
  ) {
    // The trigger is named by the picked range once there is one.
    await row
      .getByRole("button", { name: /^Select date range$|\d{4}/ })
      .click();
    const picker = page.getByRole("dialog").filter({
      has: page.getByRole("textbox", { name: "Start date" }),
    });
    if (start) {
      await picker
        .getByRole("textbox", { name: "Start date" })
        .fill(ddmmyyyy(start));
    }
    if (end) {
      await picker
        .getByRole("textbox", { name: "End date" })
        .fill(ddmmyyyy(end));
    }
    await picker.getByRole("button", { name: "Apply", exact: true }).click();
    await expect(picker).toBeHidden();
  }

  async function openRowMenu(row: Locator, page: Page) {
    await row.getByRole("button", { name: "More Actions" }).click();
    // The menu of the row before can still be fading out: use the open one.
    const menu = page.getByRole("menu").and(page.locator("[data-open]"));
    await expect(menu).toBeVisible();
    return menu;
  }

  test("records a statement from the Statements sub-tab", async ({ page }) => {
    const me = await apiRequest<{ first_name: string; last_name: string }>(
      "GET",
      "/api/v1/users/getcurrentuser/",
    );
    const started = daysAgo(14);

    await test.step("With no statements, the sub-tab offers Record Statement", async () => {
      const panel = await openStatements(page);
      await expect(panel.getByText("No Medication Statements")).toBeVisible();
      await expect(
        panel.getByText(
          "Record the medicines the patient reports taking, such as ones prescribed elsewhere.",
        ),
      ).toBeVisible();
      await panel.getByRole("link", { name: "Record Statement" }).click();
      await expect(page).toHaveURL(/\/questionnaire\/medication_statement$/);
    });

    const row = formRow(page, MEDICINES.senna.display);

    await test.step("A new medicine is reported by the patient and active", async () => {
      await addMedicine(page, MEDICINES.senna.display);
      await expect(
        row.getByRole("combobox", { name: "Source" }),
      ).toHaveAttribute("title", "Patient");
      // Active is the default, so the row shows no status badge.
      await expect(rowStatus(row, "Active")).toHaveCount(0);
      const menu = await openRowMenu(row, page);
      await expect(
        menu.getByRole("menuitemradio", { name: "Active" }),
      ).toBeChecked();
      await page.keyboard.press("Escape");
    });

    await test.step("Fill the dosage, dates, reason and note, and save", async () => {
      await fillDosage(row, page, "1 tablet at bedtime");
      await pickPeriod(row, page, { start: started });
      await row
        .getByRole("textbox", { name: "Enter reason for Medication" })
        .fill("Constipation");
      await row
        .getByRole("textbox", { name: "Enter additional notes" })
        .fill("Bought over the counter");
      await submitAndExpectSuccess(page);
      await expect(page).not.toHaveURL(/\/questionnaire\//);
    });

    await test.step("The Statements sub-tab lists it", async () => {
      const panel = await openStatements(page);
      const listed = statementRow(panel, MEDICINES.senna.display);
      // Each cell's second line (note, date) follows its first with no space.
      await expect(listed.getByRole("cell")).toHaveText([
        MEDICINES.senna.display,
        /^1 tablet at bedtime\s*Bought over the counter$/,
        `${ddmmyyyy(started)} – Ongoing`,
        "Constipation",
        new RegExp(
          `^${me.first_name} ${me.last_name}\\s*${ddmmyyyy(new Date())}$`,
        ),
      ]);

      const [saved] = await listStatements();
      expect(saved).toMatchObject({
        status: "active",
        information_source: "patient",
        medication: { code: MEDICINES.senna.code },
        dosage_text: "1 tablet at bedtime",
        reason: "Constipation",
        note: "Bought over the counter",
      });
    });
  });

  test("records a statement through a facility form picked from Forms", async ({
    page,
  }) => {
    const title = `Home medicines ${faker.string.alphanumeric(8)}`;
    await apiRequest("POST", "/api/v1/questionnaire/", {
      title,
      slug: `home-medicines-${faker.string.alphanumeric(12).toLowerCase()}`,
      status: "active",
      version: "1.0",
      subject_type: "encounter",
      auth_context: "facility",
      facility: facilityId,
      questions: [
        {
          id: faker.string.uuid(),
          link_id: "home_medicines",
          text: "Medicines taken at home",
          type: "structured",
          structured_type: "medication_statement",
        },
      ],
      actions: [],
    });
    const started = daysAgo(30);

    await test.step("Open the form from the encounter's Forms", async () => {
      await page.goto(`${encounterUrl}/updates`);
      await page.getByRole("button", { name: "Forms" }).click();
      const picker = page.getByRole("dialog", { name: "Forms", exact: true });
      await picker.getByRole("combobox").fill(title);
      await picker.getByRole("option", { name: title }).click();
      await expect(page).toHaveURL(/\/questionnaire\//);
      await expect(
        page
          .getByRole("region", { name: "Form canvas" })
          .getByText("Medicines taken at home"),
      ).toBeVisible();
    });

    await test.step("Fill and save the statement as from the sub-tab", async () => {
      await addMedicine(page, MEDICINES.apixaban.display);
      const row = formRow(page, MEDICINES.apixaban.display);
      await fillDosage(row, page, "1 tablet twice a day");
      await pickPeriod(row, page, { start: started });
      await submitAndExpectSuccess(page);
    });

    await test.step("The Statements sub-tab lists it", async () => {
      const panel = await openStatements(page);
      const listed = statementRow(panel, MEDICINES.apixaban.display);
      await expect(listed.getByRole("cell").nth(1)).toHaveText(
        "1 tablet twice a day",
      );
      await expect(listed.getByRole("cell").nth(2)).toHaveText(
        `${ddmmyyyy(started)} – Ongoing`,
      );
    });
  });

  test("requires a dosage and a start date; an earlier end date is put first", async ({
    page,
  }) => {
    await page.goto(`${encounterUrl}/questionnaire/medication_statement`);
    await addMedicine(page, MEDICINES.zinc.display);
    const row = formRow(page, MEDICINES.zinc.display);
    const save = page.getByRole("button", {
      name: "Save Changes",
      exact: true,
    });

    await test.step("Dosage and the dates are required", async () => {
      await save.click();
      await expect(row.getByText("This field is required")).toHaveCount(2);
    });

    await test.step("An end date alone is not enough", async () => {
      await fillDosage(row, page, "1 capsule daily");
      await pickPeriod(row, page, { end: daysAgo(2) });
      await save.click();
      await expect(row.getByText("Start date is required")).toBeVisible();
      await expect(row.getByText("This field is required")).toHaveCount(0);
      expect(await listStatements()).toHaveLength(0);
    });

    await test.step("The reason takes at most 100 characters", async () => {
      const reason = row.getByRole("textbox", {
        name: "Enter reason for Medication",
      });
      await reason.fill(faker.string.alpha(120));
      await expect(reason).toHaveValue(/^[a-zA-Z]{100}$/);
    });

    await test.step("Dates picked in reverse are saved in order", async () => {
      await pickPeriod(row, page, { start: daysAgo(5), end: daysAgo(20) });
      await submitAndExpectSuccess(page);

      const panel = await openStatements(page);
      await expect(
        statementRow(panel, MEDICINES.zinc.display).getByRole("cell").nth(2),
      ).toHaveText(`${ddmmyyyy(daysAgo(20))} – ${ddmmyyyy(daysAgo(5))}`);
      const [saved] = await listStatements();
      expect(saved.reason).toHaveLength(100);
    });
  });

  test("lists the patient's statements from every encounter, with search and a status filter", async ({
    page,
  }) => {
    // An earlier encounter of the patient, completed since.
    const otherEncounterId = await createTestEncounter(facilityId, patientId, {
      period: { start: daysAgo(40).toISOString() },
    });
    await seed(MEDICINES.zinc, { note: "Taken at home" });
    await seed(MEDICINES.apixaban, {
      encounterId: otherEncounterId,
      status: "completed",
      effectivePeriod: {
        start: daysAgo(40).toISOString(),
        end: daysAgo(30).toISOString(),
      },
    });
    await seed(MEDICINES.doxepin, {
      encounterId: otherEncounterId,
      status: "entered_in_error",
    });
    await setEncounterStatus(otherEncounterId, "completed", {
      period: {
        start: daysAgo(40).toISOString(),
        end: daysAgo(30).toISOString(),
      },
    });

    const panel = await openStatements(page);
    const search = panel.getByPlaceholder("Search Medications");

    await test.step("Statements of both encounters are listed; entered in error is hidden", async () => {
      const zinc = statementRow(panel, MEDICINES.zinc.display);
      await expect(zinc.getByRole("cell").nth(1)).toHaveText(
        /^1 tablet daily\s*Taken at home$/,
      );
      await expect(zinc.getByRole("cell").nth(2)).toHaveText(
        `${ddmmyyyy(daysAgo(10))} – Ongoing`,
      );
      // An active statement has no badge.
      await expect(zinc.getByRole("cell").first()).toHaveText(
        MEDICINES.zinc.display,
      );

      const apixaban = statementRow(panel, MEDICINES.apixaban.display);
      await expect(
        apixaban.getByText("Completed", { exact: true }),
      ).toBeVisible();
      await expect(apixaban.getByRole("cell").nth(2)).toHaveText(
        `${ddmmyyyy(daysAgo(40))} – ${ddmmyyyy(daysAgo(30))}`,
      );
      await expect(panel.getByText(MEDICINES.doxepin.display)).toHaveCount(0);
      await expect(panel.getByRole("row")).toHaveCount(3);
    });

    await test.step("Search narrows the list", async () => {
      await search.fill("apix");
      await expect(panel.getByRole("row")).toHaveCount(2);
      await expect(
        statementRow(panel, MEDICINES.apixaban.display),
      ).toBeVisible();
      await search.fill(faker.string.alpha(12));
      await expect(panel.getByText("No matches found")).toBeVisible();
      await search.clear();
      await expect(panel.getByRole("row")).toHaveCount(3);
    });

    await test.step("The status filter shows entered-in-error statements, struck through", async () => {
      await applyOptionFilter(page, /^status$/i, /^entered in error$/i);
      const doxepin = statementRow(panel, MEDICINES.doxepin.display);
      await expect(
        doxepin.getByText("Entered in Error", { exact: true }),
      ).toBeVisible();
      await expect(
        doxepin.getByText(MEDICINES.doxepin.display, { exact: true }),
      ).toHaveCSS("text-decoration-line", "line-through");
      await expect(panel.getByRole("row")).toHaveCount(2);
    });
  });

  test.describe("as staff", () => {
    test.beforeEach(async () => {
      await seed(MEDICINES.zinc);
    });

    async function openAsStaff(
      browser: Browser,
      baseURL: string | undefined,
      check: (panel: Locator) => Promise<void>,
    ) {
      const context = await browser.newContext({
        baseURL,
        storageState: "tests/.auth/staff.json",
      });
      try {
        await check(await openStatements(await context.newPage()));
      } finally {
        await context.close();
      }
    }

    test("staff can read the statements", async ({ browser, baseURL }) => {
      await openAsStaff(browser, baseURL, async (panel) => {
        await test.step("Staff sees the statement with its period", async () => {
          const zinc = statementRow(panel, MEDICINES.zinc.display);
          await expect(zinc.getByRole("cell").nth(2)).toHaveText(
            `${ddmmyyyy(daysAgo(10))} – Ongoing`,
          );
        });
      });
    });

    test("staff is not offered Record Statement", async ({
      browser,
      baseURL,
    }) => {
      // Staff can read clinical data but not write it. Saving the form as
      // Staff fails with "Failed to submit questionnaire".
      test.fixme(
        true,
        "Staff sees Record Statement, and saving the form then fails; canWriteClinicalData checks no write permission (src/pages/Encounters/utils/EncounterProvider.tsx:164-188, src/components/Medicine/EncounterMedicationStatements.tsx:92)",
      );
      await openAsStaff(browser, baseURL, async (panel) => {
        await expect(statementRow(panel, MEDICINES.zinc.display)).toBeVisible();
        await expect(
          panel.getByRole("link", { name: "Record Statement" }),
        ).toHaveCount(0);
      });
    });
  });

  test("changes a saved statement's status and note; its other fields are read-only", async ({
    page,
  }) => {
    await seed(MEDICINES.zinc, { reason: "Supplement", note: "Taken at home" });
    await page.goto(`${encounterUrl}/questionnaire/medication_statement`);
    const row = formRow(page, MEDICINES.zinc.display);

    await test.step("Only the note and the status can change", async () => {
      await expect(
        row.getByRole("combobox", { name: "Source" }),
      ).toBeDisabled();
      await expect(
        row.getByRole("combobox").filter({ hasText: "1 tablet daily" }),
      ).toBeDisabled();
      await expect(
        row.getByRole("button", { name: "Select date range" }),
      ).toHaveCount(0);
      await expect(
        row.getByText(`${ddmmyyyy(daysAgo(10))} – Ongoing`),
      ).toBeVisible();
      await expect(
        row.getByRole("textbox", { name: "Enter reason for Medication" }),
      ).toBeDisabled();
      await expect(
        row.getByRole("textbox", { name: "Enter additional notes" }),
      ).toBeEnabled();
    });

    await test.step("Completed with a new note is saved", async () => {
      const menu = await openRowMenu(row, page);
      await menu.getByRole("menuitemradio", { name: "Completed" }).click();
      await expect(rowStatus(row, "Completed")).toBeVisible();
      await row
        .getByRole("textbox", { name: "Enter additional notes" })
        .fill("Stopped last week");
      await submitAndExpectSuccess(page);
    });

    await test.step("The list shows the new status and note", async () => {
      const panel = await openStatements(page);
      const zinc = statementRow(panel, MEDICINES.zinc.display);
      await expect(zinc.getByText("Completed", { exact: true })).toBeVisible();
      await expect(zinc.getByRole("cell").nth(1)).toHaveText(
        /^1 tablet daily\s*Stopped last week$/,
      );
      const [saved] = await listStatements();
      expect(saved).toMatchObject({
        status: "completed",
        note: "Stopped last week",
        reason: "Supplement",
      });
    });
  });

  test("entered in error removes a statement from the list and locks it in the form", async ({
    page,
  }) => {
    await seed(MEDICINES.zinc);
    await seed(MEDICINES.senna);
    await page.goto(`${encounterUrl}/questionnaire/medication_statement`);
    const zinc = formRow(page, MEDICINES.zinc.display);
    const senna = formRow(page, MEDICINES.senna.display);

    await test.step("A new row cannot be entered in error, and Remove drops it", async () => {
      await addMedicine(page, MEDICINES.doxepin.display);
      const doxepin = formRow(page, MEDICINES.doxepin.display);
      const menu = await openRowMenu(doxepin, page);
      await expect(
        menu.getByRole("menuitemradio", { name: "Entered in Error" }),
      ).toHaveCount(0);
      await menu.getByRole("menuitem", { name: "Remove" }).click();
      const confirm = page.getByRole("alertdialog", {
        name: "Remove Medication",
      });
      await expect(confirm).toContainText(
        `Are you sure you want to remove ${MEDICINES.doxepin.display}?`,
      );
      await confirm.getByRole("button", { name: "Remove" }).click();
      await expect(page.getByRole("heading", { name: /Doxepin/ })).toHaveCount(
        0,
      );
    });

    await test.step("A saved row is entered in error from its status or with Remove", async () => {
      const zincMenu = await openRowMenu(zinc, page);
      await zincMenu
        .getByRole("menuitemradio", { name: "Entered in Error" })
        .click();
      await expect(rowStatus(zinc, "Entered in Error")).toBeVisible();

      const sennaMenu = await openRowMenu(senna, page);
      await sennaMenu.getByRole("menuitem", { name: "Remove" }).click();
      await page
        .getByRole("alertdialog", { name: "Remove Medication" })
        .getByRole("button", { name: "Remove" })
        .click();
      // A saved statement stays, marked entered in error.
      await expect(rowStatus(senna, "Entered in Error")).toBeVisible();
      await submitAndExpectSuccess(page);
    });

    await test.step("Neither is listed any more", async () => {
      const panel = await openStatements(page);
      await expect(panel.getByText("No matches found")).toBeVisible();
      await expect(panel.getByText(MEDICINES.zinc.display)).toHaveCount(0);
      await expect(panel.getByText(MEDICINES.senna.display)).toHaveCount(0);
      const saved = await listStatements();
      expect(saved.map((statement) => statement.status)).toEqual([
        "entered_in_error",
        "entered_in_error",
      ]);
    });

    await test.step("In the form, both rows are locked", async () => {
      await page.goto(`${encounterUrl}/questionnaire/medication_statement`);
      for (const row of [zinc, senna]) {
        await expect(rowStatus(row, "Entered in Error")).toBeVisible();
        await expect(
          row.getByRole("button", { name: "More Actions" }),
        ).toBeDisabled();
        await expect(
          row.getByRole("textbox", { name: "Enter additional notes" }),
        ).toBeDisabled();
      }
    });
  });
});
