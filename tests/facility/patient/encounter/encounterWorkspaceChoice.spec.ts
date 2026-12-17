import { faker } from "@faker-js/faker";
import { expect, test, type Page } from "@playwright/test";
import { createTestEncounter } from "tests/helper/encounter";
import { createDepartment } from "tests/helper/facilitySeed";
import { createSeededPatient } from "tests/helper/patientSeed";
import {
  apiLogin,
  createRoleUser,
  newSignedInPage,
  setFacilityOrganizationRole,
} from "tests/helper/roleUser";
import {
  clearWorkspaceChoice,
  createFacilityWorkspace,
  customTabTemplate,
  deleteWorkspace,
  encounterUpdatesPath,
  openWorkspacePicker,
  searchWorkspacePicker,
  setWorkspaceDepartments,
  workspaceDefaults,
  workspaceHeader,
} from "tests/helper/workspaces";
import { getFacilityId } from "tests/support/facilityId";

// The workspace choice is saved for the user and applies to every encounter
// they open, so this chooses as a disposable nurse, never as a shared
// storage-state user, and clears the choice in `finally`.

const VIEWPORT = { width: 1440, height: 1000 };

test.describe("Encounter workspace choice", () => {
  test("a chosen workspace persists across reloads and encounters, and reset clears it", async ({
    browser,
    request,
  }) => {
    test.slow();
    const facilityId = getFacilityId();
    const department = await createDepartment(request, facilityId, {
      name: `Rounds team ${faker.string.alphanumeric(8)}`,
    });
    const layout = customTabTemplate();
    const workspace = await createFacilityWorkspace({
      name: `Ward rounds layout ${faker.string.alphanumeric(8)}`,
      description: "Rounds first, then medicines",
      template: layout.template,
    });
    await setWorkspaceDepartments(workspace.id, [department.id]);
    const nurse = await createRoleUser({ role: "Nurse" });
    await setFacilityOrganizationRole({
      userId: nurse.id,
      role: "Nurse",
      organizationId: department.id,
    });
    const nurseApi = await apiLogin(nurse);
    const [firstPatient, secondPatient] = await Promise.all([
      createSeededPatient(),
      createSeededPatient(),
    ]);
    const firstPath = encounterUpdatesPath(
      firstPatient.id,
      await createTestEncounter(facilityId, firstPatient.id),
    );
    const secondPath = encounterUpdatesPath(
      secondPatient.id,
      await createTestEncounter(facilityId, secondPatient.id, {
        encounterClass: "imp",
      }),
    );
    const { context, page } = await newSignedInPage(browser, nurse, {
      viewport: VIEWPORT,
    });
    const workspaceTab = (target: Page) =>
      target.getByRole("tab", { name: layout.title, exact: true });
    const overviewTab = (target: Page) =>
      target.getByRole("tab", { name: "Overview", exact: true });
    const savedChoice = async () =>
      (await workspaceDefaults(nurseApi.headers)).find(
        ({ attribute, workspace: chosen }) =>
          attribute === "scope" && chosen.id === workspace.id,
      )?.value;

    const expectWorkspaceLayout = async (target: Page) => {
      await expect(target).toHaveURL((url) =>
        url.pathname.endsWith(`/${layout.key}`),
      );
      await expect(workspaceTab(target)).toHaveAttribute(
        "aria-selected",
        "true",
      );
      await expect(overviewTab(target)).toHaveCount(0);
      await expect(workspaceHeader(target)).toHaveAccessibleName(
        `Workspace: ${workspace.name}`,
      );
    };
    const expectStandardLayout = async (target: Page) => {
      await expect(target).toHaveURL((url) =>
        url.pathname.endsWith("/updates"),
      );
      await expect(overviewTab(target)).toHaveAttribute(
        "aria-selected",
        "true",
      );
      await expect(workspaceTab(target)).toHaveCount(0);
      await expect(workspaceHeader(target)).toHaveAccessibleName(
        "Workspace: Standard workspace",
      );
    };

    try {
      await test.step("The picker starts on the standard workspace", async () => {
        await page.goto(firstPath);
        await expectStandardLayout(page);
        const picker = await openWorkspacePicker(page);
        await expect(
          picker.getByRole("heading", {
            name: "Standard workspace",
            exact: true,
          }),
        ).toBeVisible();
        await expect(
          picker.getByText(
            "Your choice applies to all your encounters and clinical history.",
            { exact: true },
          ),
        ).toBeVisible();
        await expect(
          picker.getByRole("button", {
            name: "Reset to standard workspace",
            exact: true,
          }),
        ).toHaveCount(0);
        await expect(
          picker.getByRole("option").filter({ hasText: workspace.description }),
        ).toBeVisible();
        expect(await savedChoice()).toBeUndefined();
      });

      await test.step("Choosing a workspace opens its first tab and saves the choice on the server", async () => {
        const picker = page.getByRole("dialog", {
          name: "Workspace",
          exact: true,
        });
        const option = await searchWorkspacePicker(picker, workspace.name);
        await option.click();
        await expect(picker).toBeHidden();
        await expectWorkspaceLayout(page);
        await expect.poll(savedChoice).toBe("all");
      });

      await test.step("Go to lists only the workspace's visible tabs", async () => {
        await page.keyboard.press("Shift+E");
        const goTo = page.getByRole("group", { name: "Go to", exact: true });
        await expect(
          goTo.getByRole("option", { name: layout.title }),
        ).toBeVisible();
        await expect(
          goTo.getByRole("option", { name: "Medicines" }),
        ).toBeVisible();
        for (const hidden of ["Overview", "Notes", "Files"]) {
          await expect(goTo.getByRole("option", { name: hidden })).toHaveCount(
            0,
          );
        }
        await page.keyboard.press("Escape");
        await expect(goTo).toBeHidden();
      });

      await test.step("The choice survives a reload and applies to another encounter", async () => {
        await page.reload();
        await expectWorkspaceLayout(page);
        await page.goto(firstPath);
        await expectWorkspaceLayout(page);
        await page.goto(secondPath);
        await expectWorkspaceLayout(page);
      });

      await test.step("A new sign-in reads the same choice from the server", async () => {
        const fresh = await newSignedInPage(browser, nurse, {
          viewport: VIEWPORT,
        });
        try {
          await fresh.page.goto(secondPath);
          await expectWorkspaceLayout(fresh.page);
        } finally {
          await fresh.context.close();
        }
      });

      await test.step("Reset returns every encounter to the standard screens", async () => {
        const picker = await openWorkspacePicker(page);
        await expect(
          picker.getByRole("heading", { name: workspace.name, exact: true }),
        ).toBeVisible();
        await expect(
          picker.getByRole("option").filter({ hasText: workspace.name }),
        ).toContainText(workspace.name);
        await picker
          .getByRole("button", {
            name: "Reset to standard workspace",
            exact: true,
          })
          .click();
        await expect(picker).toBeHidden();
        await expectStandardLayout(page);
        await expect.poll(savedChoice).toBe("");
        await page.goto(firstPath);
        await expectStandardLayout(page);
      });

      await test.step("Deleting the chosen workspace falls back to the standard screens", async () => {
        const picker = await openWorkspacePicker(page);
        await (await searchWorkspacePicker(picker, workspace.name)).click();
        await expect(picker).toBeHidden();
        await expectWorkspaceLayout(page);
        await deleteWorkspace(workspace.id);
        await page.goto(firstPath);
        await expectStandardLayout(page);
        await expect(
          (await openWorkspacePicker(page)).getByRole("option").filter({
            hasText: workspace.name,
          }),
        ).toHaveCount(0);
      });
    } finally {
      await clearWorkspaceChoice(nurseApi.headers, workspace.id);
      await context.close();
      await deleteWorkspace(workspace.id);
    }
  });
});
