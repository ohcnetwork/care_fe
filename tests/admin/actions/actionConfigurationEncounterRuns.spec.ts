import { faker } from "@faker-js/faker";
import {
  getEncounterCreateDialog,
  openCreateEncounterDialog,
} from "tests/facility/patient/encounter/encounterFormHelpers";
import {
  deleteActionConfiguration,
  getActionConfiguration,
} from "tests/helper/actionConfigurations";
import {
  departmentCards,
  selectFirstAvailableDepartment,
} from "tests/helper/departmentSelect";
import { createTestPatient } from "tests/helper/patient";
import { archiveTagConfig } from "tests/helper/patientSeed";
import { pickActionInstruction } from "tests/helper/questionnaireStudio";
import { apiRequest } from "tests/helper/roleUser";
import { expectAndDismissToast, expectToast } from "tests/helper/ui";
import { expect, type Page, test } from "tests/test";

test.use({ storageState: "tests/.auth/user.json" });

/**
 * An action configuration that runs for Encounters (Admin > Actions > New
 * action configuration, "Evaluated when an encounter is created"): creating
 * an encounter tags it; once the configuration is deleted, the next
 * encounter runs nothing.
 *
 * Its "Show a message" step is configured but not checked: the encounter
 * create response carries no `_actions`, so the app shows no result toasts
 * for an encounter (reported as a bug).
 *
 * A configuration runs for every encounter created anywhere in the
 * instance, including those of specs running in parallel. An encounter
 * configuration can only read the encounter's status, class and priority
 * (not its patient), so this one holds only for a Virtual, On Hold
 * encounter of priority "Use as directed", which this test creates and the
 * API helpers never do. It is deleted (and its tag archived) in `finally`.
 */

/** The encounter this test creates, and the condition that matches only it. */
const ENCOUNTER = {
  encounterClass: { label: "Virtual", code: "vr" },
  status: { label: "On Hold", code: "on_hold" },
  priority: { label: "Use as directed", code: "use_as_directed" },
} as const;

interface EncounterTag {
  id: string;
  display: string;
}

/** Creates an active instance tag for encounters. */
function createEncounterTag(display: string): Promise<EncounterTag> {
  return apiRequest<EncounterTag>("/api/v1/tag_config/", {
    body: {
      display,
      description: "Encounter action configuration fixture",
      category: "admin",
      status: "active",
      resource: "encounter",
      priority: 100,
    },
  });
}

/**
 * Creates the {@link ENCOUNTER} for the patient from Patient Home and
 * returns its id. The backend creates one encounter at a time per facility
 * and asks to try again otherwise, so Create is clicked again then.
 */
async function createEncounterFromPatientHome(page: Page, patientId: string) {
  await openCreateEncounterDialog(page, patientId);
  const dialog = getEncounterCreateDialog(page);
  await dialog
    .getByRole("button", { name: ENCOUNTER.encounterClass.label })
    .click();
  await dialog.getByRole("combobox", { name: "Status" }).click();
  await page
    .getByRole("option", { name: ENCOUNTER.status.label, exact: true })
    .click();
  await dialog.getByRole("combobox", { name: "Priority" }).click();
  await page
    .getByRole("option", { name: ENCOUNTER.priority.label, exact: true })
    .click();
  // The form may preselect the user's preferred department.
  if ((await departmentCards(dialog).count()) === 0) {
    await selectFirstAvailableDepartment(page, dialog);
  }
  const locked = "Encounter creation failed, try again after a while";
  const submit = async () => {
    const created = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === "/api/v1/encounter/" &&
        response.request().method() === "POST",
    );
    await dialog.getByRole("button", { name: "Create Encounter" }).click();
    return created;
  };
  // Only the lock refusal is sent again; it changed nothing. Any other
  // response is the result.
  let response = await submit();
  for (const delay of [500, 1_000, 2_000, 4_000, 4_000]) {
    if (response.ok() || !(await response.text()).includes(locked)) break;
    await expectAndDismissToast(page, locked);
    await new Promise((resolve) => setTimeout(resolve, delay));
    response = await submit();
  }
  expect(response.status(), await response.text()).toBe(200);
  const { id } = (await response.json()) as { id: string };
  await expect(page.getByText("Encounter created successfully")).toBeVisible();
  return id;
}

async function encounterTagIds(encounterId: string): Promise<string[]> {
  const encounter = await apiRequest<{ tags: { id: string }[] }>(
    `/api/v1/encounter/${encounterId}/`,
  );
  return encounter.tags.map(({ id }) => id);
}

test("an Encounters configuration tags each new encounter it matches, and runs nothing once deleted", async ({
  page,
}) => {
  test.slow();
  const stamp = faker.string.alphanumeric(8);
  const patientId = await createTestPatient(`Encounter action ${stamp}`);
  const message = `Screen for fall risk ${stamp}`;
  const name = `New encounter checks ${stamp}`;
  let tag: EncounterTag | undefined;
  let configurationId: string | undefined;

  try {
    tag = await createEncounterTag(`Fall risk ${stamp}`);
    const tagDisplay = tag.display;

    await test.step("New action configuration: Runs for Encounters, a message and a tag", async () => {
      await page.goto("/admin/actions");
      await page
        .getByRole("link", { name: "New action configuration" })
        .click();
      await expect(page).toHaveURL(/\/admin\/actions\/new$/);
      await page.getByRole("textbox", { name: "Name" }).fill(name);
      await page.getByRole("combobox", { name: "Runs for" }).click();
      await page
        .getByRole("option", { name: "Encounters", exact: true })
        .click();
      await expect(
        page
          .getByText("Evaluated when an encounter is created.", {
            exact: true,
          })
          .first(),
      ).toBeVisible();

      await page.getByRole("button", { name: "Add action" }).click();
      // Only the encounter this test creates matches, so the encounters of
      // specs running in parallel are left alone. The conditions can't name
      // a patient, so encounter.spec.ts never makes this combination.
      const conditions = [
        ["Encounter class", ENCOUNTER.encounterClass.code],
        ["Status", ENCOUNTER.status.code],
        ["Priority", ENCOUNTER.priority.code],
      ] as const;
      for (const [index, [field, value]] of conditions.entries()) {
        const n = index + 1;
        await page.getByRole("button", { name: "Add a condition" }).click();
        const fieldPicker = page.getByRole("combobox", {
          name: `Condition ${n} Field`,
        });
        // A new condition starts on the first field, Status.
        await expect(fieldPicker).toHaveText("Status");
        if (field !== "Status") {
          await fieldPicker.click();
          await page.getByRole("option", { name: field, exact: true }).click();
          await expect(fieldPicker).toHaveText(field);
        }
        await page
          .getByRole("textbox", { name: `Condition ${n} Value` })
          .fill(value);
      }

      const instructions = page.getByRole("combobox", { name: "Instruction" });
      await page.getByRole("button", { name: "Add instruction" }).click();
      await pickActionInstruction(instructions.nth(0), "Show a message");
      await page.getByRole("textbox", { name: "Message" }).fill(message);
      await page.getByRole("button", { name: "Add instruction" }).click();
      await pickActionInstruction(instructions.nth(1), "Tag the encounter");
      await page.getByRole("combobox", { name: "Tag", exact: true }).click();
      await page.getByRole("option", { name: tagDisplay, exact: true }).click();

      const created = page.waitForResponse(
        (response) =>
          new URL(response.url()).pathname ===
            "/api/v1/action_configuration/" &&
          response.request().method() === "POST",
      );
      await page.getByRole("button", { name: "Save", exact: true }).click();
      const response = await created;
      expect(response.ok()).toBe(true);
      configurationId = ((await response.json()) as { id: string }).id;
      await expectToast(page, "Action configuration created");
      const saved = await getActionConfiguration(configurationId);
      expect(saved?.action_context).toBe("ENCOUNTER");
      for (const value of Object.values(ENCOUNTER)) {
        expect(saved?.actions[0].condition).toContain(`"${value.code}"`);
      }
      expect(saved?.actions[0].instructions.map(({ slug }) => slug)).toEqual([
        "show_message",
        "tag_encounter",
      ]);
    });

    await test.step("Creating an encounter tags the encounter", async () => {
      const encounterId = await createEncounterFromPatientHome(page, patientId);
      // Another run of this spec in parallel may tag it too, with its tag.
      expect(await encounterTagIds(encounterId)).toContain(tag!.id);
      await expect(
        page
          .getByRole("region", { name: "Encounter Tags", exact: true })
          .getByText(tagDisplay, { exact: true }),
      ).toBeVisible();
    });

    await test.step("Delete the configuration", async () => {
      await page.goto(`/admin/actions/${configurationId}`);
      await page.getByRole("button", { name: "Delete", exact: true }).click();
      await page
        .getByRole("alertdialog")
        .getByRole("button", { name: "Delete", exact: true })
        .click();
      await expectToast(page, "Action configuration deleted");
      expect(await getActionConfiguration(configurationId!)).toBeUndefined();
    });

    await test.step("The next encounter runs nothing", async () => {
      const encounterId = await createEncounterFromPatientHome(page, patientId);
      expect(await encounterTagIds(encounterId)).not.toContain(tag!.id);
    });
  } finally {
    try {
      if (configurationId) await deleteActionConfiguration(configurationId);
    } finally {
      if (tag) await archiveTagConfig(tag);
    }
  }
});
