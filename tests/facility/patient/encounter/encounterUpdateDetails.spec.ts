import { faker } from "@faker-js/faker";
import { expect, type Page, test } from "@playwright/test";
import { encounterStatusCombobox } from "tests/facility/patient/encounter/encounterFormHelpers";
import {
  createLifecycleEncounter,
  editEncounterLink,
  encounterAction,
  encounterRegion,
  getEncounter,
  type LifecycleEncounter,
  newStaffPage,
  openEncounter,
  openEncounterActions,
  openEncounterForm,
  saveChangesButton,
  sidePanelTab,
  statusBadge,
} from "tests/facility/patient/encounter/encounterLifecycle";
import { setEncounterStatus } from "tests/helper/encounter";
import { submitAndExpectSuccess } from "tests/helper/questionnaire";
import { expectToast } from "tests/helper/ui";

test.use({ storageState: "tests/.auth/user.json" });

// Update encounter details (flows/clinical/encounter/update-encounter-details):
// status, priority, hospital identifier and hospitalization details, and
// closing an encounter as Cancelled or Entered in error.

/** A select of the encounter form; its label is not tied to the trigger. */
const formSelect = (page: Page, label: string) =>
  page
    .locator('label[data-slot="label"]')
    .filter({ hasText: new RegExp(`^${label}$`) })
    .locator("..")
    .getByRole("combobox");

async function choose(page: Page, label: string, option: string) {
  await formSelect(page, label).click();
  await page.getByRole("option", { name: option, exact: true }).click();
  await expect(formSelect(page, label)).toHaveText(option);
}

const hospitalIdentifier = (page: Page) =>
  page.getByPlaceholder("IP/OP/OBS/EMR number", { exact: true });

test.describe("Update encounter details", () => {
  test("saves the priority and hospital identifier, and the identifier finds the visit", async ({
    page,
  }) => {
    const encounter = await createLifecycleEncounter();
    const identifier = `IP-${faker.string.alphanumeric(10).toUpperCase()}`;
    const { patient } = await getEncounter(encounter.encounterId);

    await test.step("Set the priority and the hospital identifier", async () => {
      await openEncounter(page, encounter);
      await openEncounterForm(page);
      await expect(formSelect(page, "Priority")).toHaveText("Routine");
      await expect(hospitalIdentifier(page)).toHaveValue("");
      // Only Inpatient, Observation and Emergency encounters have them.
      await expect(
        page.getByRole("heading", { name: "Hospitalization Details" }),
      ).toHaveCount(0);
      await expect(
        page.getByRole("button", { name: "Mark for discharge" }),
      ).toHaveCount(0);

      await choose(page, "Priority", "Urgent");
      await hospitalIdentifier(page).fill(identifier);
      await submitAndExpectSuccess(page);
    });

    await test.step("The details bar shows the new priority", async () => {
      await expect(page).toHaveURL((url) => url.pathname.endsWith("/updates"));
      await expect(
        encounterRegion(page).getByText("Urgent", { exact: true }),
      ).toBeVisible();
      await expect(
        encounterRegion(page).getByText("Routine", { exact: true }),
      ).toHaveCount(0);
      const saved = await getEncounter(encounter.encounterId);
      expect(saved.priority).toBe("urgent");
      expect(saved.external_identifier).toBe(identifier);
    });

    await test.step("The form opens with the saved values after a reload", async () => {
      await page.reload();
      await openEncounterForm(page);
      await expect(formSelect(page, "Priority")).toHaveText("Urgent");
      await expect(hospitalIdentifier(page)).toHaveValue(identifier);
    });

    await test.step("Visit ID contains finds the encounter in All Encounters", async () => {
      await page.goto(
        `/facility/${encounter.facilityId}/encounters/patients/all`,
      );
      const search = page.getByRole("combobox", { name: /^search visits$/i });
      await search.fill(identifier);
      const visitId = page.getByRole("option", {
        name: new RegExp(`visit id contains ${identifier}`, "i"),
      });
      await expect(visitId).toHaveText(
        new RegExp(`^Visit ID contains ${identifier}\\s*1 visit$`),
      );
      await visitId.click();
      await expect(page).toHaveURL(
        (url) => url.searchParams.get("external_identifier") === identifier,
      );
      const cards = page.locator('[data-cy="encounter-card"]');
      await expect(cards).toHaveCount(1);
      await expect(cards).toContainText(patient.name);
    });
  });

  test("inpatient hospitalization details show in the side panel", async ({
    page,
  }) => {
    const encounter = await createLifecycleEncounter({ encounterClass: "imp" });
    const panel = page.getByRole("region", {
      name: "Hospitalization Details",
      exact: true,
    });

    await test.step("Without hospitalization details there is no panel", async () => {
      await openEncounter(page, encounter);
      await expect(sidePanelTab(page, "Details")).toBeVisible();
      await expect(
        page.getByRole("region", { name: "Discharge Details", exact: true }),
      ).toContainText("Not Discharged");
      await expect(panel).toHaveCount(0);
    });

    await test.step("Fill the hospitalization details", async () => {
      await openEncounterForm(page);
      await expect(
        page.getByRole("heading", { name: "Hospitalization Details" }),
      ).toBeVisible();
      const readmission = page.getByRole("switch");
      await expect(readmission).toHaveCount(1);
      await readmission.click();
      await expect(readmission).toBeChecked();
      await choose(page, "Admit Source", "From outpatient department");
      await choose(page, "Diet Preference", "Vegetarian");
      await submitAndExpectSuccess(page);
    });

    await test.step("The Hospitalization Details panel shows them", async () => {
      await expect(page).toHaveURL((url) => url.pathname.endsWith("/updates"));
      await expect(panel).toBeVisible();
      await expect(
        panel.getByText("Re-Admission", { exact: true }),
      ).toBeVisible();
      await expect(
        panel.getByText("Admission Source", { exact: true }).locator(".."),
      ).toContainText("From outpatient department");
      await expect(
        panel.getByText("Diet Preference", { exact: true }).locator(".."),
      ).toContainText("Vegetarian");
      const { hospitalization } = await getEncounter(encounter.encounterId);
      expect(hospitalization).toMatchObject({
        re_admission: true,
        admit_source: "outp",
        diet_preference: "vegetarian",
      });
    });

    await test.step("The panel's edit button opens the form with the values", async () => {
      await panel.getByRole("link", { name: "Edit", exact: true }).click();
      await expect(saveChangesButton(page)).toBeVisible();
      await expect(page).toHaveURL(
        (url) => url.searchParams.get("return_page") === "updates",
      );
      await expect(page.getByRole("switch")).toBeChecked();
      await expect(formSelect(page, "Admit Source")).toHaveText(
        "From outpatient department",
      );
      await expect(formSelect(page, "Diet Preference")).toHaveText(
        "Vegetarian",
      );
    });
  });

  for (const { label, status } of [
    { label: "Cancelled", status: "cancelled" },
    { label: "Entered in error", status: "entered_in_error" },
  ] as const) {
    test(`closing as ${label} makes the encounter read-only`, async ({
      page,
    }) => {
      const encounter = await createLifecycleEncounter();

      await test.step(`Save the encounter as ${label}`, async () => {
        await openEncounter(page, encounter);
        await openEncounterForm(page);
        await encounterStatusCombobox(page).click();
        // The form offers neither Completed nor Discharged.
        await expect(page.getByRole("option")).toHaveText([
          "Planned",
          "In Progress",
          "On Hold",
          "Cancelled",
          "Discontinued",
          "Entered in error",
        ]);
        await page.getByRole("option", { name: label, exact: true }).click();
        await submitAndExpectSuccess(page);
      });

      await expectReadOnly(page, encounter, label);

      await test.step("The encounter is closed without an end date", async () => {
        const saved = await getEncounter(encounter.encounterId);
        expect(saved.status).toBe(status);
        expect(saved.period.end ?? null).toBeNull();
      });
    });
  }

  test("a discharged encounter offers only Discharged and In Progress", async ({
    page,
  }) => {
    const encounter = await createLifecycleEncounter({ encounterClass: "imp" });
    await setEncounterStatus(encounter.encounterId, "discharged");

    await openEncounter(page, encounter);
    await expect(statusBadge(page)).toHaveAccessibleName(
      "Status History: Discharged",
    );
    // A discharged encounter is still open for changes.
    await openEncounterForm(page);
    await expect(encounterStatusCombobox(page)).toHaveText("Discharged");
    await encounterStatusCombobox(page).click();
    await expect(page.getByRole("option")).toHaveText([
      "In Progress",
      "Discharged",
    ]);
    await page.keyboard.press("Escape");
    await expect(
      page.getByRole("button", { name: "Mark for discharge" }),
    ).toHaveCount(0);
  });

  test("staff sees Edit, but the save is refused", async ({ browser }) => {
    const encounter = await createLifecycleEncounter();
    const { context, page } = await newStaffPage(browser);
    try {
      await attemptPriorityChangeAsStaff(page, encounter);

      await test.step("Nothing is saved", async () => {
        expect((await getEncounter(encounter.encounterId)).priority).toBe(
          "routine",
        );
      });
    } finally {
      await context.close();
    }
  });

  test("the refused save names the missing permission", async ({ browser }) => {
    test.fixme(
      true,
      'Expected the error panel to show "You do not have permission to update encounter" (doc); it shows "Validation failed": mapBatchErrors reads only `errors` of a failed sub-request, not the 403 `detail` (src/components/QuestionnaireV2/fill/submit/mapBatchErrors.ts:98-112).',
    );
    const encounter = await createLifecycleEncounter();
    const { context, page } = await newStaffPage(browser);
    try {
      await attemptPriorityChangeAsStaff(page, encounter);
      await expect(
        page
          .getByRole("alert")
          .filter({ hasText: "Failed to submit questionnaire" }),
      ).toContainText("You do not have permission to update encounter");
    } finally {
      await context.close();
    }
  });
});

/** As staff: Edit shows, and saving a new priority fails. */
async function attemptPriorityChangeAsStaff(
  page: Page,
  encounter: LifecycleEncounter,
) {
  await test.step("Edit and Update Encounter Details are offered", async () => {
    await openEncounter(page, encounter);
    await expect(editEncounterLink(page)).toBeVisible();
    const actions = await openEncounterActions(page);
    await expect(
      encounterAction(actions, "Update Encounter Details"),
    ).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(actions).toBeHidden();
  });

  await test.step("Saving a new priority is refused", async () => {
    await openEncounterForm(page);
    await choose(page, "Priority", "Urgent");
    await saveChangesButton(page).click();
    await expectToast(page, "Failed to submit questionnaire");
    await expect(
      page
        .getByRole("alert")
        .filter({ hasText: "Failed to submit questionnaire" }),
    ).toBeVisible();
  });
}

/** A closed encounter has no write controls, also after a reload. */
async function expectReadOnly(
  page: Page,
  encounter: LifecycleEncounter,
  label: string,
) {
  await test.step(`The ${label} encounter has no write controls`, async () => {
    await openEncounter(page, encounter);
    await expect(statusBadge(page)).toHaveAccessibleName(
      `Status History: ${label}`,
    );
    await expect(sidePanelTab(page, "Details")).toBeVisible();
    await expect(editEncounterLink(page)).toHaveCount(0);
    await expect(sidePanelTab(page, "Actions")).toHaveCount(0);
    for (const name of ["Start Encounter", "Complete", "Mark for discharge"]) {
      await expect(
        encounterRegion(page).getByRole("button", { name, exact: true }),
      ).toHaveCount(0);
    }

    const actions = await openEncounterActions(page);
    await expect(encounterAction(actions, "Location History")).toBeVisible();
    for (const name of [
      "Update Encounter Details",
      "Mark as Completed",
      "Assign Location",
      "Restart Encounter",
    ]) {
      await expect(encounterAction(actions, name)).toHaveCount(0);
    }
    await page.keyboard.press("Escape");
  });
}
