import { expect, test, type Page } from "@playwright/test";
import {
  encounterAction,
  openEncounterActions,
  statusBadge,
} from "tests/facility/patient/encounter/encounterLifecycle";
import {
  departmentCards,
  departmentTrigger,
  selectDepartment,
} from "tests/helper/departmentSelect";
import { setEncounterStatus } from "tests/helper/encounter";
import { createDepartment } from "tests/helper/facilitySeed";
import { createQuestionnaireEncounter } from "tests/helper/questionnaire";
import { adminApiHeaders, apiBaseUrl } from "tests/helper/questionnaireV2";
import {
  apiRequest,
  createRoleUser,
  facilityRootOrganizationId,
  newSignedInPage,
} from "tests/helper/roleUser";
import { expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

test.use({ storageState: "tests/.auth/user.json" });

test.describe("Manage departments/teams association to an encounter", () => {
  let facilityId: string;
  let patientId: string;
  let encounterId: string;

  // Each test gets its own encounter. Other specs create in-progress
  // encounters without departments, so "the first encounter in the list"
  // may have nothing to remove.
  test.beforeEach(async () => {
    facilityId = getFacilityId();
    ({ patientId, encounterId } =
      await createQuestionnaireEncounter(facilityId));
  });

  const dialog = (page: Page) =>
    page.getByRole("dialog", { name: "Manage Organizations" });

  const encounterUrl = () =>
    `/facility/${facilityId}/patient/${patientId}/encounter/${encounterId}/updates`;

  /** The Departments and Teams panel on the Details tab of the side panel. */
  const departmentsPanel = (page: Page) =>
    page.getByRole("region", { name: "Departments and Teams", exact: true });

  /** A department in the open department picker, found by its name. */
  async function pickerRow(page: Page, name: string) {
    await page.getByRole("combobox", { name: "Search departments" }).fill(name);
    return page.getByRole("treeitem", { name, exact: true }).first();
  }

  /** The encounter's departments, as the API returns them. */
  async function encounterDepartmentIds() {
    const { organizations } = await apiRequest<{
      organizations: { id: string }[];
    }>(`/api/v1/encounter/${encounterId}/`);
    return organizations.map(({ id }) => id);
  }

  async function openDepartmentsDialog(page: Page) {
    await page.goto(encounterUrl());
    await page.getByRole("tab", { name: "Actions" }).click();
    await page
      .getByRole("tabpanel", { name: "Actions" })
      .getByRole("button", { name: "Update Department" })
      .click();
    await expect(dialog(page)).toBeVisible();
  }

  test("Delete organization from encounter", async ({ page, request }) => {
    const name = `Encounter department ${Date.now()}`;
    const created = await request.post(
      `${apiBaseUrl()}/api/v1/facility/${facilityId}/organizations/`,
      {
        headers: adminApiHeaders(),
        data: { name, org_type: "dept", facility: facilityId },
      },
    );
    expect(created.ok(), await created.text()).toBe(true);
    const organization = (await created.json()) as { id: string };
    const linked = await request.post(
      `${apiBaseUrl()}/api/v1/encounter/${encounterId}/organizations_add/`,
      {
        headers: adminApiHeaders(),
        data: { organization: organization.id },
      },
    );
    expect(linked.ok(), await linked.text()).toBe(true);

    await openDepartmentsDialog(page);
    // The current departments list renders each one as a row with its name
    // and a trash button.
    const row = dialog(page)
      .locator("div")
      .filter({ has: page.getByText(name, { exact: true }) })
      .filter({ has: page.locator(".lucide-trash-2") });
    await row.last().getByRole("button").click();
    await expectToast(page, "Organization removed successfully");
    await expect(row).toHaveCount(0);
    await expect(
      dialog(page).getByText("No organizations added yet"),
    ).toBeVisible();
    expect(await encounterDepartmentIds()).toEqual([]);

    // The panel says so too.
    await dialog(page).getByRole("button", { name: "Close" }).click();
    await expect(dialog(page)).toBeHidden();
    await page.getByRole("tab", { name: "Details", exact: true }).click();
    await expect(
      departmentsPanel(page).getByText("No Department and Teams"),
    ).toBeVisible();
    await expect(departmentsPanel(page)).not.toContainText(name);
  });

  test("An added department is listed and cannot be added again", async ({
    browser,
    request,
  }) => {
    // A user of its own, whose only department is Administration: with it
    // already linked, the picker selects nothing when the sheet opens. (The
    // admin's departments are shared, so other tests can change them.)
    const user = await createRoleUser({ role: "Facility Admin" });
    const administrationId = await facilityRootOrganizationId(facilityId);
    await apiRequest(`/api/v1/encounter/${encounterId}/organizations_add/`, {
      body: { organization: administrationId },
    });
    const department = await createDepartment(request, facilityId);
    const { context, page } = await newSignedInPage(browser, user);
    try {
      await test.step("Nothing selected: Add Organizations is disabled", async () => {
        await openDepartmentsDialog(page);
        await expect(
          dialog(page).getByText(
            "Add or remove organizations from this encounter",
          ),
        ).toBeVisible();
        await expect(dialog(page)).toContainText(
          "Current OrganizationsAdministration",
        );
        await expect(departmentCards(dialog(page))).toHaveCount(0);
        await expect(
          dialog(page).getByRole("button", { name: "Add Organizations" }),
        ).toBeDisabled();
      });

      await test.step("A linked department is marked Linked and cannot be picked", async () => {
        await departmentTrigger(dialog(page)).click();
        const linked = await pickerRow(page, "Administration");
        await expect(linked.getByText("Linked", { exact: true })).toBeVisible();
        await expect(
          linked.getByRole("checkbox", { name: "Administration", exact: true }),
        ).toBeDisabled();
        // With nothing picked, the picker offers Close rather than Done.
        await page.keyboard.press("Escape");
        await expect(
          page.getByRole("combobox", { name: "Search departments" }),
        ).toBeHidden();
        await expect(dialog(page)).toBeVisible();
      });

      await test.step("Add the new department", async () => {
        await selectDepartment(page, dialog(page), department.name, {
          multiple: true,
        });
        await expect(departmentCards(dialog(page))).toHaveText([
          new RegExp(department.name),
        ]);
        await dialog(page)
          .getByRole("button", { name: "Add Organizations" })
          .click();
        await expectToast(page, "Organization added successfully");
        await expect(dialog(page)).toBeHidden();
        expect(await encounterDepartmentIds()).toEqual(
          expect.arrayContaining([administrationId, department.id]),
        );
      });

      await test.step("The panel and Current Organizations list it", async () => {
        await page.getByRole("tab", { name: "Details", exact: true }).click();
        await expect(
          departmentsPanel(page).getByText(department.name, { exact: true }),
        ).toBeVisible();
        await expect(
          departmentsPanel(page).getByText("Administration", { exact: true }),
        ).toBeVisible();
        await page.reload();
        await departmentsPanel(page)
          .getByRole("button", { name: "Update Department" })
          .click();
        await expect(dialog(page)).toHaveText(
          new RegExp(`Current Organizations[\\s\\S]*${department.name}`),
        );
      });

      await test.step("The picker now marks it Linked", async () => {
        await departmentTrigger(dialog(page)).click();
        const row = await pickerRow(page, department.name);
        await expect(row.getByText("Linked", { exact: true })).toBeVisible();
        await expect(
          row.getByRole("checkbox", { name: department.name, exact: true }),
        ).toBeDisabled();
      });
    } finally {
      await context.close();
    }
  });

  test("Linking a department gives its members access to the encounter", async ({
    page,
    browser,
    request,
  }) => {
    const department = await createDepartment(request, facilityId);
    const nurse = await createRoleUser({
      role: "Nurse",
      facilityOrganizationId: department.id,
    });
    const { context, page: nursePage } = await newSignedInPage(browser, nurse);
    try {
      await test.step("Before: a nurse of the department is refused", async () => {
        await nursePage.goto(encounterUrl());
        await expectToast(
          nursePage,
          "You do not have permission to view this encounter",
        );
        await expect(statusBadge(nursePage)).toHaveCount(0);
      });

      await test.step("The admin links the department", async () => {
        await openDepartmentsDialog(page);
        await selectDepartment(page, dialog(page), department.name, {
          multiple: true,
        });
        await dialog(page)
          .getByRole("button", { name: "Add Organizations" })
          .click();
        await expectToast(page, "Organization added successfully");
      });

      await test.step("After: the nurse opens the encounter", async () => {
        await nursePage.goto(encounterUrl());
        await expect(statusBadge(nursePage)).toBeVisible();
        await expect(
          departmentsPanel(nursePage).getByText(department.name, {
            exact: true,
          }),
        ).toBeVisible();
      });
    } finally {
      await context.close();
    }
  });

  test("A closed encounter has no Update Department", async ({ page }) => {
    await setEncounterStatus(encounterId, "completed");

    await test.step("Open the completed encounter", async () => {
      await page.goto(encounterUrl());
      await expect(statusBadge(page)).toHaveAccessibleName(
        "Status History: Completed",
      );
    });

    await test.step("Nothing offers Update Department", async () => {
      await expect(departmentsPanel(page)).toBeVisible();
      await expect(
        departmentsPanel(page).getByRole("button", {
          name: "Update Department",
        }),
      ).toHaveCount(0);
      await expect(page.getByRole("tab", { name: "Actions" })).toHaveCount(0);
      const actions = await openEncounterActions(page);
      await expect(encounterAction(actions, "Update Department")).toHaveCount(
        0,
      );
    });
  });
});
