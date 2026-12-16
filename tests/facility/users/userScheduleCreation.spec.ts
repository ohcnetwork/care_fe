import { faker } from "@faker-js/faker";
import { Page, expect, test } from "@playwright/test";
import { addMonths, format, setDate } from "date-fns";
import {
  FACILITY_TIME_ZONE,
  createPractitioner,
  facilityDay,
} from "tests/helper/appointments";
import {
  departmentCards,
  selectDepartment,
} from "tests/helper/departmentSelect";
import { getFieldErrorMessage } from "tests/helper/error";
import {
  KITCHEN_SINK_INSTANCE_SLUG,
  getQuestionnaireIdBySlug,
} from "tests/helper/questionnaireV2";
import { facilityOrganizationIdByName } from "tests/helper/roleUser";
import {
  WEEKDAYS,
  editTemplateSheet,
  fillCreateTemplateSheet,
  fillSession,
  fillValidPeriod,
  openEditTemplateSheet,
  practitionerSchedulePath,
  scheduleButton,
  showScheduleMonth,
  templateCard,
} from "tests/helper/scheduleHome";
import { expectAndDismissToast, expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

test.use({ storageState: "tests/.auth/user.json" });

// Constants
const SCHEDULE_CONSTANTS = {
  DEFAULT_SLOT_COUNT: 1,
  MID_MONTH_DAY: 15,
  TIME_DISPLAY_FORMAT: {
    "10:00-15:00": "10 AM - 3 PM",
  },
  WEEKDAYS: ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"],
  WEEKDAY_ABBREVIATIONS: "Mon, Tue, Wed, Thu, Fri",
} as const;

// Types
interface ScheduleTestData {
  templateName: string;
  sessionTitle: string;
  startTime: string;
  endTime: string;
  patientsPerSlot: string;
  weekdays: readonly string[];
  displayTime: string;
}

// Helper Classes

class ScheduleFormPage {
  constructor(private readonly page: Page) {}

  async fillTemplateName(name: string): Promise<void> {
    await this.page
      .getByRole("textbox", { name: "Template Name *" })
      .fill(name);
  }

  async selectValidPeriod(
    startMonthOffset: number,
    endMonthOffset: number,
  ): Promise<void> {
    const midMonth = (offset: number) =>
      format(
        addMonths(
          setDate(new Date(), SCHEDULE_CONSTANTS.MID_MONTH_DAY),
          offset,
        ),
        "dd/MM/yyyy",
      );

    await this.page.getByRole("button", { name: /^Valid Period/ }).click();
    await this.page
      .getByRole("textbox", { name: "Start date", exact: true })
      .fill(midMonth(startMonthOffset));
    await this.page
      .getByRole("textbox", { name: "End date", exact: true })
      .fill(midMonth(endMonthOffset));
    await this.page.getByRole("button", { name: "Apply", exact: true }).click();
  }

  async selectWeekdays(weekdays: readonly string[]): Promise<void> {
    const formItemDiv = this.page.locator('div[data-slot="form-item"]');
    for (const day of weekdays) {
      await formItemDiv.getByRole("button", { name: day }).click();
    }
  }

  async fillSessionDetails(data: {
    title: string;
    startTime: string;
    endTime: string;
    patientsPerSlot: string;
  }): Promise<void> {
    await this.page
      .getByRole("textbox", { name: "Session Title *" })
      .fill(data.title);
    await this.page
      .getByRole("textbox", { name: "Start Time *" })
      .fill(data.startTime);
    await this.page
      .getByRole("textbox", { name: "End Time *" })
      .fill(data.endTime);
    await this.page
      .getByRole("switch", { name: "Auto-fill slot duration" })
      .click();
    await this.page
      .getByRole("spinbutton", { name: "Patients per Slot *" })
      .fill(data.patientsPerSlot);
  }

  getSlotCountInput() {
    return this.page.locator('input[name="availabilities.0.num_of_slots"]');
  }

  async getAutoFilledSlotDuration(): Promise<string> {
    const slotDurationInput = this.page.getByRole("spinbutton", {
      name: "Slot duration (mins.)",
    });
    return await slotDurationInput.inputValue();
  }

  async submitTemplate(): Promise<void> {
    await this.page.getByRole("button", { name: "Save" }).click();
  }
}

class ScheduleCardPage {
  constructor(private readonly page: Page) {}

  getScheduleCard(templateName: string) {
    return templateCard(this.page, templateName);
  }

  async verifyCardContent(
    templateName: string,
    data: {
      sessionTitle: string;
      displayTime: string;
      slotDuration: string;
      numberOfSlots: number;
    },
  ): Promise<void> {
    const card = this.getScheduleCard(templateName);

    await expect(card).toBeVisible();
    await expect(card).toContainText(
      `Scheduled for: ${SCHEDULE_CONSTANTS.WEEKDAY_ABBREVIATIONS}`,
    );

    const session = card
      .getByRole("listitem")
      .filter({ hasText: data.sessionTitle });
    await expect(session).toBeVisible();
    await expect(session).toContainText(
      `Appointment|${data.numberOfSlots} slots of ${data.slotDuration} mins.`,
    );
    await expect(session).toContainText(data.displayTime);
  }

  async openEditForm(templateName: string): Promise<void> {
    await openEditTemplateSheet(this.page, templateName);
  }
}

class ScheduleEditSheetPage {
  constructor(private readonly page: Page) {}

  private get sheet() {
    return editTemplateSheet(this.page);
  }

  async verifySheetVisible(): Promise<void> {
    await expect(this.sheet).toBeVisible();
    await expect(
      this.sheet.getByRole("heading", { name: "Edit Schedule Template" }),
    ).toBeVisible();
  }

  async verifyTemplateDetails(data: {
    templateName: string;
    sessionTitle: string;
    slotDuration: string;
    patientsPerSlot: string;
    numberOfSlots: number;
    weekdays: readonly string[];
    displayTime: string;
  }): Promise<void> {
    await expect(
      this.sheet.getByRole("textbox", { name: "Template Name *" }),
    ).toHaveValue(data.templateName);

    await this.verifyValidPeriodPresent();

    await expect(
      this.sheet.getByText(data.sessionTitle, { exact: true }),
    ).toBeVisible();

    await expect(
      this.sheet.getByText("Appointment", { exact: true }),
    ).toBeVisible();

    await this.verifySlotConfiguration(data.slotDuration, data.patientsPerSlot);

    await this.verifySessionCapacity(data.numberOfSlots, data.patientsPerSlot);

    await this.verifyWeekdaySchedules(data.weekdays, data.displayTime);
  }

  private async verifyValidPeriodPresent(): Promise<void> {
    const validPeriod = this.sheet.getByRole("button", {
      name: /^Valid Period/,
    });
    await expect(validPeriod).toBeVisible();
    await expect(validPeriod).toHaveText(/\d{4}$/);
  }

  /** The box of a session that starts with `title` ("Slot Configuration", …). */
  private sessionBox(title: string) {
    return this.sheet.getByText(title, { exact: true }).locator("..");
  }

  private async verifySlotConfiguration(
    slotDuration: string,
    patientsPerSlot: string,
  ): Promise<void> {
    await expect(this.sessionBox("Slot Configuration")).toContainText(
      new RegExp(
        `${slotDuration}\\s*minutes\\s*×\\s*${patientsPerSlot}\\s*Patients`,
      ),
    );
  }

  private async verifySessionCapacity(
    numberOfSlots: number,
    patientsPerSlot: string,
  ): Promise<void> {
    await expect(this.sessionBox("Session Capacity")).toContainText(
      new RegExp(
        `${numberOfSlots}\\s*Slots\\s*×\\s*${patientsPerSlot}\\s*Patients\\s*= ${numberOfSlots * Number(patientsPerSlot)} Total Patients`,
      ),
    );
  }

  private async verifyWeekdaySchedules(
    weekdays: readonly string[],
    displayTime: string,
  ): Promise<void> {
    for (const day of weekdays) {
      await expect(
        this.sheet.getByText(new RegExp(`^${day}\\s*${displayTime}$`)),
      ).toBeVisible();
    }
  }
}

// Test Data Factory
class ScheduleTestDataFactory {
  static createWeekdaySchedule(): ScheduleTestData {
    return {
      templateName: `${faker.lorem.words(2)} ${faker.string.alphanumeric(6)}`,
      sessionTitle: faker.lorem.words(2),
      startTime: "10:00",
      endTime: "15:00",
      patientsPerSlot: "300",
      weekdays: SCHEDULE_CONSTANTS.WEEKDAYS,
      displayTime: "10 AM - 3 PM",
    };
  }
}

test.describe("Schedule Template Management", () => {
  let facilityId: string;

  test.beforeEach(async ({ page }) => {
    facilityId = getFacilityId();
    // A practitioner of its own: templates for the shared admin would add
    // slots to every admin schedule of those days.
    const practitioner = await createPractitioner();
    await page.goto(`/facility/${facilityId}/users/${practitioner.username}`);
    await page.getByRole("tab", { name: "Availability" }).click();
  });

  test("should create and verify a weekday schedule template", async ({
    page,
  }) => {
    const testData = ScheduleTestDataFactory.createWeekdaySchedule();
    const formPage = new ScheduleFormPage(page);
    const cardPage = new ScheduleCardPage(page);
    const editSheetPage = new ScheduleEditSheetPage(page);

    // Navigate to create template form - wait for button to be visible
    await expect(
      page.getByRole("button", { name: "Create Template" }),
    ).toBeVisible({ timeout: 10000 });
    await page.getByRole("button", { name: "Create Template" }).click();
    await expect(
      page.getByRole("textbox", { name: "Template Name *" }),
    ).toBeVisible();

    // Fill template form
    await formPage.fillTemplateName(testData.templateName);
    await formPage.selectValidPeriod(1, 2);
    await formPage.selectWeekdays(testData.weekdays);

    await formPage.fillSessionDetails({
      title: testData.sessionTitle,
      startTime: testData.startTime,
      endTime: testData.endTime,
      patientsPerSlot: testData.patientsPerSlot,
    });

    const slotDuration = await formPage.getAutoFilledSlotDuration();

    const encounterType = page.getByRole("combobox", {
      name: /type of encounter/i,
    });
    await expect(encounterType).toHaveText(/not specified/i);
    await encounterType.click();
    await page.getByRole("option", { name: "Ambulatory", exact: true }).click();

    // Submit and verify success
    const [create] = await Promise.all([
      page.waitForRequest(
        (request) =>
          request.method() === "POST" &&
          new URL(request.url()).pathname ===
            `/api/v1/facility/${facilityId}/schedule/`,
      ),
      formPage.submitTemplate(),
    ]);
    expect(create.postDataJSON()).toHaveProperty("encounter_type", "amb");
    await expect(
      page
        .getByRole("region", { name: "Notifications alt+T" })
        .getByRole("listitem")
        .filter({ hasText: "Schedule template created successfully" }),
    ).toBeVisible();

    // Navigate to created schedule - wait for Next Month button to be visible
    const nextMonthButton = page.getByRole("button", { name: "Next Month" });
    await expect(nextMonthButton).toBeVisible({ timeout: 10000 });
    await nextMonthButton.click();

    // Verify schedule card
    await cardPage.verifyCardContent(testData.templateName, {
      sessionTitle: testData.sessionTitle,
      displayTime: testData.displayTime,
      slotDuration,
      numberOfSlots: SCHEDULE_CONSTANTS.DEFAULT_SLOT_COUNT,
    });

    // Open and verify edit form
    await cardPage.openEditForm(testData.templateName);
    await editSheetPage.verifySheetVisible();
    await editSheetPage.verifyTemplateDetails({
      templateName: testData.templateName,
      sessionTitle: testData.sessionTitle,
      slotDuration,
      patientsPerSlot: testData.patientsPerSlot,
      numberOfSlots: SCHEDULE_CONSTANTS.DEFAULT_SLOT_COUNT,
      weekdays: testData.weekdays,
      displayTime: testData.displayTime,
    });
  });

  test("should allow clearing and re-entering the number of slots", async ({
    page,
  }) => {
    const testData = ScheduleTestDataFactory.createWeekdaySchedule();
    const formPage = new ScheduleFormPage(page);
    const cardPage = new ScheduleCardPage(page);
    const slotCountInput = formPage.getSlotCountInput();
    const slotDurationInput = page.getByRole("spinbutton", {
      name: "Slot duration (mins.)",
    });

    await test.step("Fill the template form with auto-fill enabled", async () => {
      await page.getByRole("button", { name: "Create Template" }).click();
      await formPage.fillTemplateName(testData.templateName);
      await formPage.selectValidPeriod(1, 2);
      await formPage.selectWeekdays(testData.weekdays);
      await formPage.fillSessionDetails({
        title: testData.sessionTitle,
        startTime: testData.startTime,
        endTime: testData.endTime,
        patientsPerSlot: testData.patientsPerSlot,
      });
      await expect(slotCountInput).toHaveValue("1");
      await expect(slotDurationInput).toHaveValue("300");
    });

    await test.step("Clearing the slot count keeps the field empty", async () => {
      await slotCountInput.clear();
      await expect(slotCountInput).toHaveValue("");
      await expect(slotDurationInput).toHaveValue("");
    });

    await test.step("Saving with an empty slot count shows an error", async () => {
      await formPage.submitTemplate();
      await expect(getFieldErrorMessage(slotCountInput)).toContainText(
        "This field is required",
      );
      await expect(
        page.getByRole("textbox", { name: "Template Name *" }),
      ).toBeVisible();
    });

    await test.step("Entering a new slot count recalculates the duration", async () => {
      await slotCountInput.pressSequentially("6");
      await expect(slotCountInput).toHaveValue("6");
      await expect(slotDurationInput).toHaveValue("50");
      await expect(getFieldErrorMessage(slotCountInput)).toBeHidden();
      await expect(getFieldErrorMessage(slotDurationInput)).toBeHidden();
    });

    await test.step("Template is created with the new slot count", async () => {
      await formPage.submitTemplate();
      await expectToast(page, "Schedule template created successfully");
      await page.getByRole("button", { name: "Next Month" }).click();
      await cardPage.verifyCardContent(testData.templateName, {
        sessionTitle: testData.sessionTitle,
        displayTime: testData.displayTime,
        slotDuration: "50",
        numberOfSlots: 6,
      });
    });
  });

  test("should not validate the number of slots when auto-fill is off", async ({
    page,
  }) => {
    const testData = ScheduleTestDataFactory.createWeekdaySchedule();
    const formPage = new ScheduleFormPage(page);
    const cardPage = new ScheduleCardPage(page);
    const slotCountInput = formPage.getSlotCountInput();
    const slotDurationInput = page.getByRole("spinbutton", {
      name: "Slot duration (mins.)",
    });

    await test.step("Fill the template form with auto-fill enabled", async () => {
      await page.getByRole("button", { name: "Create Template" }).click();
      await formPage.fillTemplateName(testData.templateName);
      await formPage.selectValidPeriod(1, 2);
      await formPage.selectWeekdays(testData.weekdays);
      await formPage.fillSessionDetails({
        title: testData.sessionTitle,
        startTime: testData.startTime,
        endTime: testData.endTime,
        patientsPerSlot: testData.patientsPerSlot,
      });
      await expect(slotCountInput).toHaveValue("1");
    });

    await test.step("Saving with an empty slot count shows an error", async () => {
      await slotCountInput.clear();
      await formPage.submitTemplate();
      await expect(getFieldErrorMessage(slotCountInput)).toContainText(
        "This field is required",
      );
    });

    await test.step("Turning auto-fill off hides the slot count and asks for a duration", async () => {
      await page
        .getByRole("switch", { name: "Auto-fill slot duration" })
        .click();
      await expect(slotCountInput).toBeHidden();
      await expect(slotDurationInput).toBeEnabled();
      await expect(slotDurationInput).toHaveValue("");
    });

    await test.step("Template is created with a manual slot duration", async () => {
      await slotDurationInput.fill("60");
      await formPage.submitTemplate();
      await expectToast(page, "Schedule template created successfully");
      await page.getByRole("button", { name: "Next Month" }).click();
      await cardPage.verifyCardContent(testData.templateName, {
        sessionTitle: testData.sessionTitle,
        displayTime: testData.displayTime,
        slotDuration: "60",
        numberOfSlots: 5,
      });
    });
  });

  test.describe("Schedule exception form", () => {
    test("should reject whitespace-only input in required text fields", async ({
      page,
    }) => {
      await page
        .getByRole("button", { name: "Exceptions", exact: true })
        .click();
      await page
        .getByRole("button", { name: "Add Exception", exact: true })
        .click();

      const sheet = page
        .getByRole("dialog")
        .filter({ hasText: "Add Schedule Exceptions" });
      const reasonInput = sheet.getByRole("textbox", { name: "Reason *" });
      await reasonInput.fill("   ");

      await sheet
        .getByRole("button", { name: "Confirm Unavailability" })
        .click();

      const errorMessage = getFieldErrorMessage(reasonInput);
      await expect(errorMessage).toBeVisible();
      await expect(errorMessage).toHaveText("This field is required");
    });
  });

  test.describe("Edit schedule template form", () => {
    test("should reject whitespace-only input in required text fields", async ({
      page,
    }) => {
      const testData = ScheduleTestDataFactory.createWeekdaySchedule();
      const formPage = new ScheduleFormPage(page);
      const cardPage = new ScheduleCardPage(page);
      const editSheetPage = new ScheduleEditSheetPage(page);
      const sheet = page
        .getByRole("dialog")
        .filter({ hasText: "Edit Schedule Template" });

      await test.step("Create a template and open its edit sheet", async () => {
        await page.getByRole("button", { name: "Create Template" }).click();
        await formPage.fillTemplateName(testData.templateName);
        await formPage.selectValidPeriod(1, 2);
        await formPage.selectWeekdays(testData.weekdays);
        await formPage.fillSessionDetails({
          title: testData.sessionTitle,
          startTime: testData.startTime,
          endTime: testData.endTime,
          patientsPerSlot: testData.patientsPerSlot,
        });
        await formPage.submitTemplate();
        await expectToast(page, "Schedule template created successfully");
        await page.getByRole("button", { name: "Next Month" }).click();
        await cardPage.openEditForm(testData.templateName);
        await editSheetPage.verifySheetVisible();
      });

      await test.step("Template name rejects only spaces", async () => {
        const templateNameInput = sheet.getByRole("textbox", {
          name: "Template Name *",
        });
        await expect(templateNameInput).toHaveValue(testData.templateName);
        await templateNameInput.fill("   ");
        await sheet.getByRole("button", { name: "Save", exact: true }).click();

        const errorMessage = getFieldErrorMessage(templateNameInput);
        await expect(errorMessage).toBeVisible();
        await expect(errorMessage).toHaveText("This field is required");
      });

      await test.step("New session title rejects only spaces", async () => {
        await sheet
          .getByRole("button", { name: "Add another session" })
          .click();
        const sessionTitleInput = sheet.getByRole("textbox", {
          name: "Session Title *",
        });
        await sessionTitleInput.fill("   ");
        await sheet
          .getByRole("button", { name: "Create", exact: true })
          .click();

        const errorMessage = getFieldErrorMessage(sessionTitleInput);
        await expect(errorMessage).toBeVisible();
        await expect(errorMessage).toHaveText("This field is required");
      });
    });
  });
});

test.describe("Create Template on a new practitioner", () => {
  test.use({ timezoneId: FACILITY_TIME_ZONE });

  const createSheet = (page: Page) =>
    page.getByRole("dialog", { name: "Create Schedule Template", exact: true });

  test("checks the template form before saving, and the server refuses sessions that cannot be split", async ({
    page,
  }) => {
    const practitioner = await createPractitioner();
    const day = facilityDay(1);
    await page.goto(
      practitionerSchedulePath(getFacilityId(), practitioner.username),
    );
    await scheduleButton(page, "Create Template").click();
    const sheet = createSheet(page);
    const save = sheet.getByRole("button", { name: "Save", exact: true });
    const slotDuration = sheet.getByRole("spinbutton", {
      name: "Slot duration (mins.) *",
    });

    await test.step("Empty fields are required", async () => {
      await save.click();
      await expect(
        getFieldErrorMessage(
          sheet.getByRole("textbox", { name: "Template Name *" }),
        ),
      ).toHaveText("This field is required");
      await expect(
        getFieldErrorMessage(
          sheet.getByRole("button", { name: /^Valid Period/ }),
        ),
      ).toHaveText("This field is required");
      await expect(
        sheet.getByText("Select at least one weekday", { exact: true }),
      ).toBeVisible();
      await expect(
        getFieldErrorMessage(
          sheet.getByRole("textbox", { name: "Session Title *" }),
        ),
      ).toHaveText("This field is required");
    });

    await test.step("A session must end after it starts", async () => {
      await sheet
        .getByRole("textbox", { name: "Template Name *" })
        .fill(`Clinic ${faker.string.alphanumeric(8)}`);
      await fillValidPeriod(page, sheet, day, day);
      for (const weekday of WEEKDAYS) {
        await sheet.getByRole("button", { name: weekday, exact: true }).click();
      }
      await fillSession(sheet, {
        title: `Clinic ${faker.string.alphanumeric(6)}`,
        start: "11:00",
        end: "10:00",
        slotMinutes: 15,
        patientsPerSlot: 2,
      });
      await save.click();
      await expect(
        getFieldErrorMessage(
          sheet.getByRole("textbox", { name: "Start Time *" }),
        ),
      ).toHaveText("Start time must be before end time");
    });

    await test.step("A template needs a session", async () => {
      // The removed session stays on screen until the sheet renders again;
      // see the fixme test below.
      await sheet.getByRole("button", { name: "Remove", exact: true }).click();
      await save.click();
      await expect(
        sheet.getByText("Add at least one session", { exact: true }),
      ).toBeVisible();
      await expect(
        sheet.getByRole("textbox", { name: "Session Title *" }),
      ).toHaveCount(0);
    });

    await test.step("The server refuses slots that do not fill the session", async () => {
      await sheet.getByRole("button", { name: "Add another session" }).click();
      await fillSession(sheet, {
        title: `Clinic ${faker.string.alphanumeric(6)}`,
        start: "10:00",
        end: "11:00",
        slotMinutes: 25,
        patientsPerSlot: 2,
      });
      await save.click();
      await expectAndDismissToast(
        page,
        "Value error, Availability duration must be a multiple of slot size in minutes",
      );
      await slotDuration.fill("1");
      await save.click();
      await expectAndDismissToast(
        page,
        "Value error, Too many slots per availability. Maximum allowed is 30 slots per availability session.",
      );
    });

    await test.step("The sessions of a template cannot overlap", async () => {
      await slotDuration.fill("15");
      await sheet.getByRole("button", { name: "Add another session" }).click();
      await fillSession(sheet, {
        title: `Second clinic ${faker.string.alphanumeric(6)}`,
        start: "10:30",
        end: "11:30",
        slotMinutes: 15,
        patientsPerSlot: 2,
      });
      await save.click();
      await expectToast(
        page,
        "Value error, Availability time ranges are overlapping",
      );
    });

    await sheet.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(sheet).toBeHidden();
    await showScheduleMonth(page, day);
    await expect(
      page.getByText("No schedule templates found for this month.", {
        exact: true,
      }),
    ).toBeVisible();
  });

  // Expected: Remove takes the session out of the sheet at once. Actual: it
  // stays on screen, with its values, until something else renders the sheet
  // again (Save, or typing in another field). The handler splices the array
  // that form.getValues returns and sets the same array back
  // (src/pages/Scheduling/components/CreateScheduleTemplateSheet.tsx:494-499).
  test.fixme("Remove takes a session out of the sheet at once", async ({
    page,
  }) => {
    const practitioner = await createPractitioner();
    await page.goto(
      practitionerSchedulePath(getFacilityId(), practitioner.username),
    );
    await scheduleButton(page, "Create Template").click();
    const sheet = createSheet(page);
    await sheet.getByRole("button", { name: "Add another session" }).click();
    await expect(
      sheet.getByRole("textbox", { name: "Session Title *" }),
    ).toHaveCount(2);

    await sheet
      .getByRole("button", { name: "Remove", exact: true })
      .last()
      .click();

    await expect(
      sheet.getByRole("textbox", { name: "Session Title *" }),
    ).toHaveCount(1);
  });

  test("saves the encounter defaults, including the form to open, and refuses a care team member twice", async ({
    page,
  }) => {
    const facilityId = getFacilityId();
    const practitioner = await createPractitioner();
    const member = await createPractitioner();
    const day = facilityDay(1);
    const name = `Clinic ${faker.string.alphanumeric(8)}`;
    const department = "General Medicine";
    const form = "E2E Kitchen Sink (Instance)";
    await page.goto(
      practitionerSchedulePath(facilityId, practitioner.username),
    );

    const sheet = await fillCreateTemplateSheet(page, {
      name,
      from: day,
      to: day,
      session: {
        title: `Morning clinic ${faker.string.alphanumeric(6)}`,
        start: "09:00",
        end: "10:00",
        slotMinutes: 15,
        patientsPerSlot: 4,
      },
    });
    const careTeam = sheet.getByRole("group", { name: "Care Team" });

    /** Picks the member and a role, then selects Add. */
    async function addCareTeamMember() {
      await careTeam.getByRole("combobox", { name: "Select Member" }).click();
      const picker = page.getByRole("dialog", { name: "Select Member" });
      await picker
        .getByRole("combobox", { name: "Search" })
        .fill(member.username);
      await picker
        .getByRole("option")
        .filter({ hasText: member.username })
        .click();
      await careTeam.getByRole("combobox", { name: "Select Role" }).click();
      await page
        .getByPlaceholder("Select Role", { exact: true })
        .fill("Acupuncturist");
      await page
        .getByRole("option", { name: "Acupuncturist", exact: true })
        .click();
      await careTeam.getByRole("button", { name: "Add", exact: true }).click();
    }

    await test.step("Fill the encounter defaults", async () => {
      await selectDepartment(page, sheet, department, { multiple: true });
      await expect(departmentCards(sheet)).toContainText(department);
      await addCareTeamMember();
      await expect(careTeam.getByRole("listitem")).toHaveCount(1);
      await expect(careTeam.getByRole("listitem")).toContainText(
        `${member.name}Acupuncturist`,
      );
      await addCareTeamMember();
      await expectToast(page, "Member already added");
      await expect(careTeam.getByRole("listitem")).toHaveCount(1);

      await sheet.getByRole("combobox", { name: "Type of Encounter" }).click();
      await page
        .getByRole("option", { name: "Ambulatory", exact: true })
        .click();

      await sheet.getByRole("combobox", { name: "Form to open" }).click();
      const forms = page.getByRole("dialog", { name: "Forms" });
      await forms.getByRole("combobox", { name: "Search Forms" }).fill(form);
      await forms.getByRole("option", { name: form, exact: true }).click();
      await expect(
        sheet.getByRole("combobox", { name: "Form to open" }),
      ).toHaveText(form);
    });

    const created = page.waitForRequest(
      (request) =>
        request.method() === "POST" &&
        new URL(request.url()).pathname ===
          `/api/v1/facility/${facilityId}/schedule/`,
    );
    await sheet.getByRole("button", { name: "Save", exact: true }).click();
    expect((await created).postDataJSON()).toMatchObject({
      encounter_type: "amb",
      questionnaire_id: await getQuestionnaireIdBySlug(
        KITCHEN_SINK_INSTANCE_SLUG,
      ),
      organizations: [await facilityOrganizationIdByName(department)],
      care_team: [{ user_id: member.id, role: { display: "Acupuncturist" } }],
    });
    await expectToast(page, "Schedule template created successfully");

    await test.step("The edit sheet shows the saved defaults", async () => {
      await showScheduleMonth(page, day);
      const edit = await openEditTemplateSheet(page, name);
      await expect(departmentCards(edit)).toContainText(department);
      await expect(
        edit.getByRole("group", { name: "Care Team" }).getByRole("listitem"),
      ).toContainText(`${member.name}Acupuncturist`);
      await expect(
        edit.getByRole("combobox", { name: "Type of Encounter" }),
      ).toHaveText("Ambulatory");
      await expect(
        edit.getByRole("combobox", { name: "Form to open" }),
      ).toHaveText(form);
    });
  });
});
