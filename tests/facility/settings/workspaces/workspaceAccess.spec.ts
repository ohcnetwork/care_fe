import { faker } from "@faker-js/faker";
import { expect, test, type Request } from "@playwright/test";
import {
  departmentCards,
  selectDepartment,
} from "tests/helper/departmentSelect";
import { createTestEncounter } from "tests/helper/encounter";
import { createDepartment } from "tests/helper/facilitySeed";
import { createSeededPatient } from "tests/helper/patientSeed";
import {
  createRoleUser,
  newSignedInPage,
  setFacilityOrganizationRole,
} from "tests/helper/roleUser";
import { expectAndDismissToast, expectToast } from "tests/helper/ui";
import {
  createFacilityWorkspace,
  customTabTemplate,
  deleteWorkspace,
  encounterUpdatesPath,
  facilityWorkspacesNamed,
  openWorkspacePicker,
  searchWorkspacePicker,
  workspaceDepartmentIds,
} from "tests/helper/workspaces";
import { getFacilityId } from "tests/support/facilityId";

test.use({ viewport: { width: 1440, height: 1000 } });

test.describe("Workspace permissions", () => {
  test.describe("as a nurse", () => {
    test.use({ storageState: "tests/.auth/nurse.json" });

    test("a nurse can open the workspace list but cannot save a workspace", async ({
      page,
    }) => {
      const facilityId = getFacilityId();
      const name = `Nurse workspace ${faker.string.alphanumeric(8)}`;
      const nameField = page.getByRole("textbox", {
        name: "Name",
        exact: true,
      });
      const create = page.getByRole("button", {
        name: "Create workspace",
        exact: true,
      });
      const saveError = page.getByRole("alert").filter({
        hasText:
          "Unable to save the workspace. Your changes are still here. Please try again.",
      });
      const refusedCreate = async () => {
        const response = page.waitForResponse(
          (res) =>
            new URL(res.url()).pathname === "/api/v1/workspace/" &&
            res.request().method() === "POST",
        );
        await create.click();
        expect((await response).status()).toBe(403);
        await expectAndDismissToast(
          page,
          "You are not authorized to create a workspace",
        );
        await expect(saveError).toBeVisible();
        await expect(nameField).toHaveValue(name);
        await expect(page).toHaveURL((url) =>
          url.pathname.endsWith("/settings/workspaces/create"),
        );
      };

      await test.step("The workspace list opens with Create workspace", async () => {
        await page.goto(`/facility/${facilityId}/settings/workspaces`);
        await expect(
          page.getByRole("heading", { name: "Workspaces", exact: true }),
        ).toBeVisible();
        await page
          .getByRole("link", { name: "Create workspace", exact: true })
          .click();
        await expect(nameField).toBeVisible();
      });

      await test.step("Saving a facility workspace is refused and keeps the edits", async () => {
        await nameField.fill(name);
        await refusedCreate();
      });

      await test.step("Saving a personal workspace is refused too", async () => {
        await page
          .getByRole("combobox", { name: "Workspace ownership", exact: true })
          .click();
        await page
          .getByRole("option", { name: "Personal workspace", exact: true })
          .click();
        await expect(
          page.getByRole("combobox", {
            name: "Workspace ownership",
            exact: true,
          }),
        ).toHaveText("Personal workspace");
        await refusedCreate();
        expect(await facilityWorkspacesNamed(name)).toHaveLength(0);
      });
    });
  });

  test.describe("department sharing", () => {
    test.use({ storageState: "tests/.auth/facilityAdmin.json" });

    test("sharing a facility workspace with a department puts it in that department's picker, and removing it takes it away", async ({
      page,
      browser,
      request,
    }) => {
      test.slow();
      const facilityId = getFacilityId();
      const department = await createDepartment(request, facilityId, {
        name: `Ward team ${faker.string.alphanumeric(8)}`,
      });
      const { template } = customTabTemplate();
      const workspace = await createFacilityWorkspace({
        name: `Shared workspace ${faker.string.alphanumeric(8)}`,
        template,
      });
      // Both nurses can open every encounter of the facility through its
      // root organization; only one of them is also in the department.
      const departmentNurse = await createRoleUser({ role: "Nurse" });
      await setFacilityOrganizationRole({
        userId: departmentNurse.id,
        role: "Nurse",
        organizationId: department.id,
      });
      const patient = await createSeededPatient();
      const encounterId = await createTestEncounter(facilityId, patient.id);
      const encounterPath = encounterUpdatesPath(patient.id, encounterId);
      const access = page.getByRole("region", {
        name: "Departments with access",
        exact: true,
      });
      const saveAccess = access.getByRole("button", {
        name: "Save access",
        exact: true,
      });
      const emptyHint = access.getByText(
        "No departments selected. Access is limited to administrators with workspace management permission.",
        { exact: true },
      );
      const departmentCard = departmentCards(access).filter({
        hasText: department.name,
      });
      const configWrites: Request[] = [];
      page.on("request", (req) => {
        const path = new URL(req.url()).pathname;
        if (
          path === `/api/v1/workspace/${workspace.id}/` &&
          req.method() !== "GET"
        )
          configWrites.push(req);
      });
      const inside = await newSignedInPage(browser, departmentNurse, {
        viewport: { width: 1440, height: 1000 },
      });
      const outside = await browser.newContext({
        storageState: "tests/.auth/nurse.json",
        viewport: { width: 1440, height: 1000 },
      });
      const outsidePage = await outside.newPage();

      const pickerOffers = async (nursePage: typeof page, offered: boolean) => {
        await nursePage.goto(encounterPath);
        const picker = await openWorkspacePicker(nursePage);
        const options = await searchWorkspacePicker(picker, workspace.name);
        if (offered) {
          await expect(options).toHaveCount(1);
        } else {
          await expect(options).toHaveCount(0);
          await expect(
            picker.getByText("No workspaces found", { exact: true }),
          ).toBeVisible();
        }
        await nursePage.keyboard.press("Escape");
      };

      try {
        await test.step("Before sharing, neither nurse is offered the workspace", async () => {
          await pickerOffers(inside.page, false);
          await pickerOffers(outsidePage, false);
        });

        await test.step("The facility admin shares it with the department", async () => {
          await page.goto(
            `/facility/${facilityId}/settings/workspaces/${workspace.id}/edit`,
          );
          await page
            .getByRole("button", { name: /^General settings\b/ })
            .click();
          await expect(emptyHint).toBeVisible();
          await expect(saveAccess).toBeDisabled();
          await selectDepartment(page, access, department.name, {
            multiple: true,
          });
          await expect(departmentCard).toBeVisible();
          await expect(emptyHint).toHaveCount(0);
          await expect(saveAccess).toBeEnabled();
          await saveAccess.click();
          await expectAndDismissToast(page, "Workspace access saved");
          await expect(saveAccess).toBeDisabled();
          // Access is saved on its own; the configuration is untouched.
          expect(configWrites).toHaveLength(0);
          await expect(
            page.getByRole("button", { name: "Save Changes", exact: true }),
          ).toBeDisabled();
          expect(await workspaceDepartmentIds(workspace.id)).toEqual([
            department.id,
          ]);
          await page.reload();
          await page
            .getByRole("button", { name: /^General settings\b/ })
            .click();
          await expect(departmentCard).toBeVisible();
          await expect(saveAccess).toBeDisabled();
        });

        await test.step("A nurse in the department is offered it; a nurse outside is not", async () => {
          await pickerOffers(inside.page, true);
          await pickerOffers(outsidePage, false);
        });

        await test.step("Removing the department takes it out of her picker", async () => {
          await departmentCard
            .getByRole("button", { name: /^Remove / })
            .click();
          await expect(departmentCard).toHaveCount(0);
          await expect(emptyHint).toBeVisible();
          await saveAccess.click();
          await expectToast(page, "Workspace access saved");
          await expect(saveAccess).toBeDisabled();
          expect(await workspaceDepartmentIds(workspace.id)).toEqual([]);
          await pickerOffers(inside.page, false);
        });
      } finally {
        await inside.context.close();
        await outside.close();
        await deleteWorkspace(workspace.id);
      }
    });
  });
});
