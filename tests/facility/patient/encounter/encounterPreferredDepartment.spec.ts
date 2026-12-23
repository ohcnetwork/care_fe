import { faker } from "@faker-js/faker";
import { type Browser, expect, type Page, test } from "@playwright/test";
import {
  departmentCards,
  departmentTrigger,
  selectDepartment,
} from "tests/helper/departmentSelect";
import {
  createDepartment,
  type SeededDepartment,
} from "tests/helper/facilitySeed";
import { createTestPatient } from "tests/helper/patient";
import { openPatientHome } from "tests/helper/patientHome";
import {
  createRoleUser,
  newSignedInPage,
  setFacilityOrganizationRole,
} from "tests/helper/roleUser";
import { expectAndDismissToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

import { getEncounterCreateDialog } from "./encounterFormHelpers";

/**
 * The preferred department (the star on a department card) of the
 * encounter forms, against the real backend. A nurse of two departments
 * gets nothing preselected until she stars one in "Initiate Patient
 * Encounter"; then the encounter form of any patient, and the admission
 * page, start with it, and the picker marks it "Preferred". Starring it
 * again removes the preference. A nurse of a single department gets that
 * department without any preference. Each nurse is a disposable user, so
 * the preferences are her own.
 */

const panel = (page: Page, name: string) =>
  page.getByRole("region", { name, exact: true });

/**
 * A department's row in the open picker. The picker lists the user's own
 * departments ("My departments") before all of them, so a department of
 * hers has two rows; this is the first.
 */
const pickerRow = (page: Page, name: string) =>
  page.getByRole("tree").getByRole("treeitem", { name, exact: true }).first();

/** Patient Home > Create Encounter, for this patient. */
async function openEncounterForm(page: Page, patientId: string) {
  await openPatientHome(page, getFacilityId(), patientId);
  await page.getByRole("button", { name: "Create Encounter" }).click();
  const dialog = getEncounterCreateDialog(page);
  await expect(dialog).toBeVisible();
  // The department picker is ready once it can be opened.
  await expect(departmentTrigger(dialog)).toBeEnabled();
  return dialog;
}

async function cancelEncounterForm(page: Page) {
  const dialog = getEncounterCreateDialog(page);
  await dialog.getByRole("button", { name: /^Cancel\b/ }).click();
  await expect(dialog).toHaveCount(0);
}

async function newNurse(browser: Browser, departments: SeededDepartment[]) {
  const [first, ...others] = departments;
  const nurse = await createRoleUser({
    role: "Nurse",
    facilityOrganizationId: first.id,
  });
  for (const department of others) {
    await setFacilityOrganizationRole({
      userId: nurse.id,
      role: nurse.role,
      organizationId: department.id,
    });
  }
  return newSignedInPage(browser, nurse);
}

test.describe("Preferred encounter department", () => {
  test("a starred department is preselected for every patient and on admission until unstarred", async ({
    browser,
    request,
  }) => {
    test.slow();
    const facilityId = getFacilityId();
    const stamp = faker.string.alphanumeric(8);
    const [cardiology, nephrology] = await Promise.all([
      createDepartment(request, facilityId, { name: `Cardiology ${stamp}` }),
      createDepartment(request, facilityId, { name: `Nephrology ${stamp}` }),
    ]);
    const [firstPatient, secondPatient] = await Promise.all([
      createTestPatient("Preferred Dept"),
      createTestPatient("Preferred Dept"),
    ]);
    const { context, page } = await newNurse(browser, [cardiology, nephrology]);
    try {
      await test.step("With two departments, nothing is preselected; star the chosen one", async () => {
        const dialog = await openEncounterForm(page, firstPatient);
        await expect(departmentCards(dialog)).toHaveCount(0);
        await selectDepartment(page, dialog, cardiology.name, {
          multiple: true,
        });
        const card = departmentCards(dialog).filter({
          hasText: cardiology.name,
        });
        await card
          .getByRole("button", { name: "Mark as preferred", exact: true })
          .click();
        await expectAndDismissToast(page, "Marked as preferred");
        await expect(
          card.getByRole("button", {
            name: "Remove from preferred",
            exact: true,
          }),
        ).toBeVisible();
        await cancelEncounterForm(page);
      });

      await test.step("Another patient's encounter form starts with it, marked Preferred in the picker", async () => {
        const dialog = await openEncounterForm(page, secondPatient);
        await expect(departmentCards(dialog)).toHaveCount(1);
        await expect(departmentCards(dialog)).toContainText(cardiology.name);
        await departmentTrigger(dialog).click();
        const row = pickerRow(page, cardiology.name);
        await expect(row).toContainText("Preferred");
        await expect(row).toHaveAttribute("aria-checked", "true");
        await expect(pickerRow(page, nephrology.name)).toBeVisible();
        await expect(pickerRow(page, nephrology.name)).not.toContainText(
          "Preferred",
        );
        await page.getByRole("button", { name: /^Done\b/ }).click();
        await cancelEncounterForm(page);
      });

      await test.step("Admit Patient starts with it too", async () => {
        await openPatientHome(page, facilityId, secondPatient);
        await page.getByRole("button", { name: /Admission$/ }).click();
        await expect(
          page.getByRole("heading", { name: "Admit Patient", exact: true }),
        ).toBeVisible();
        const cards = departmentCards(panel(page, "Departments and Teams"));
        await expect(cards).toHaveCount(1);
        await expect(cards).toContainText(cardiology.name);
      });

      await test.step("Starring it again removes the preference", async () => {
        const dialog = await openEncounterForm(page, firstPatient);
        const card = departmentCards(dialog).filter({
          hasText: cardiology.name,
        });
        await card
          .getByRole("button", { name: "Remove from preferred", exact: true })
          .click();
        await expectAndDismissToast(page, "Removed from preferred");
        await expect(
          card.getByRole("button", { name: "Mark as preferred", exact: true }),
        ).toBeVisible();
        await cancelEncounterForm(page);
      });

      await test.step("The next encounter form preselects nothing again", async () => {
        const dialog = await openEncounterForm(page, secondPatient);
        await departmentTrigger(dialog).click();
        await expect(pickerRow(page, cardiology.name)).toBeVisible();
        await expect(pickerRow(page, cardiology.name)).not.toContainText(
          "Preferred",
        );
        await expect(pickerRow(page, cardiology.name)).toHaveAttribute(
          "aria-checked",
          "false",
        );
        await page.keyboard.press("Escape");
        await expect(page.getByRole("tree")).toHaveCount(0);
        await expect(departmentCards(dialog)).toHaveCount(0);
        await cancelEncounterForm(page);
      });
    } finally {
      await context.close();
    }
  });

  test("a nurse of one department with no preference gets that department preselected", async ({
    browser,
    request,
  }) => {
    const facilityId = getFacilityId();
    const department = await createDepartment(request, facilityId, {
      name: `Dialysis ${faker.string.alphanumeric(8)}`,
    });
    const patientId = await createTestPatient("Sole Dept");
    const { context, page } = await newNurse(browser, [department]);
    try {
      const dialog = await test.step("Open the encounter form", () =>
        openEncounterForm(page, patientId));

      await test.step("Her one department is preselected, not preferred", async () => {
        await expect(departmentCards(dialog)).toHaveCount(1);
        await expect(departmentCards(dialog)).toContainText(department.name);
        await expect(
          departmentCards(dialog).getByRole("button", {
            name: "Mark as preferred",
            exact: true,
          }),
        ).toBeVisible();
        await cancelEncounterForm(page);
      });
    } finally {
      await context.close();
    }
  });
});
