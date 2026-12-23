import { faker } from "@faker-js/faker";
import { expect, test, type Page, type Request } from "@playwright/test";
import { createTestEncounter } from "tests/helper/encounter";
import { createSeededPatient } from "tests/helper/patientSeed";
import { expectAndDismissToast, expectToast } from "tests/helper/ui";
import {
  deleteWorkspace,
  encounterUpdatesPath,
  findWorkspace,
  openWorkspacePicker,
  searchWorkspacePicker,
} from "tests/helper/workspaces";
import { getFacilityId } from "tests/support/facilityId";

// A facility admin manages facility workspaces from facility Settings. This
// only views the encounter picker: choosing a workspace would change the
// encounter pages of every spec that signs in as care-fac-admin.
test.use({
  storageState: "tests/.auth/facilityAdmin.json",
  viewport: { width: 1440, height: 1000 },
});

const STATUS_HINTS = {
  Active: "Available on encounters to everyone with access.",
  Draft: "Not offered on encounters yet. Keep it here while you set it up.",
  Archived:
    "No longer offered on encounters. People who chose it see the standard encounter again.",
} as const;

type StatusLabel = keyof typeof STATUS_HINTS;

const isWorkspaceWrite = (request: Request) =>
  new URL(request.url()).pathname.startsWith("/api/v1/workspace/") &&
  request.method() !== "GET";

/** Narrows the workspace list to `name` on one status tab. */
async function showListTab(page: Page, status: StatusLabel, name: string) {
  await page.getByRole("tab", { name: status, exact: true }).click();
  await expect(
    page.getByRole("tab", { name: status, exact: true }),
  ).toHaveAttribute("aria-selected", "true");
  await page.getByRole("textbox", { name: "Search", exact: true }).fill(name);
}

test.describe("Facility workspace lifecycle", () => {
  test("a facility admin creates, renames, publishes, archives and deletes a facility workspace", async ({
    page,
  }) => {
    test.slow();
    const facilityId = getFacilityId();
    const listPath = `/facility/${facilityId}/settings/workspaces`;
    const suffix = faker.string.alphanumeric(8);
    const name = `Lifecycle workspace ${suffix}`;
    const renamed = `Ward board ${suffix}`;
    const description = faker.lorem.sentence();
    const writes: Request[] = [];
    page.on("request", (request) => {
      if (isWorkspaceWrite(request)) writes.push(request);
    });

    const nameField = page.getByRole("textbox", { name: "Name", exact: true });
    const descriptionField = page.getByRole("textbox", {
      name: "Description",
      exact: true,
    });
    const statusField = page.getByRole("combobox", {
      name: "Status",
      exact: true,
    });
    const createButton = page.getByRole("button", {
      name: "Create workspace",
      exact: true,
    });
    const saveButton = page.getByRole("button", {
      name: "Save Changes",
      exact: true,
    });
    const generalSettings = page.getByRole("button", {
      name: /^General settings\b/,
    });
    const access = page.getByRole("region", {
      name: "Departments with access",
      exact: true,
    });
    // "Edit workspace / <name>"; the slash is decorative.
    const editHeading = page.getByRole("heading", {
      level: 1,
      name: /^Edit workspace/,
    });
    const editLink = () =>
      page.getByRole("link", { name: `Edit: ${renamed}`, exact: true });
    let workspaceId: string | undefined;

    const openSettings = async () => {
      if ((await generalSettings.getAttribute("aria-expanded")) !== "true") {
        await generalSettings.click();
      }
      await expect(nameField).toBeVisible();
    };
    const setStatus = async (status: StatusLabel) => {
      await statusField.click();
      await page.getByRole("option", { name: status, exact: true }).click();
      await expect(statusField).toHaveText(status);
      await expect(
        page.getByText(STATUS_HINTS[status], { exact: true }),
      ).toBeVisible();
    };
    const saveChanges = async () => {
      const response = page.waitForResponse(
        (res) =>
          res.url().endsWith(`/api/v1/workspace/${workspaceId}/`) &&
          res.request().method() === "PUT",
      );
      await saveButton.click();
      expect((await response).ok()).toBe(true);
      await expectAndDismissToast(page, "Workspace updated");
      await expect(page.getByText("No changes to save")).toBeVisible();
      await expect(saveButton).toBeDisabled();
    };

    // The facility admin opens an encounter to see what the picker offers.
    const patient = await createSeededPatient();
    const encounterId = await createTestEncounter(facilityId, patient.id);
    const encounterPath = encounterUpdatesPath(patient.id, encounterId);
    const pickerOffers = async (offered: boolean) => {
      await page.goto(encounterPath);
      const picker = await openWorkspacePicker(page);
      const options = await searchWorkspacePicker(picker, renamed);
      if (offered) {
        await expect(options).toHaveCount(1);
      } else {
        await expect(options).toHaveCount(0);
        await expect(
          picker.getByText("No workspaces found", { exact: true }),
        ).toBeVisible();
      }
      await page.keyboard.press("Escape");
      await expect(picker).toBeHidden();
    };

    try {
      await test.step("The create form refuses a blank or overlong name", async () => {
        await page.goto(listPath);
        await expect(
          page.getByRole("heading", { name: "Workspaces", exact: true }),
        ).toBeVisible();
        await page
          .getByRole("link", { name: "Create workspace", exact: true })
          .click();
        await expect(
          page.getByRole("heading", { name: "Create workspace" }),
        ).toBeVisible();
        await expect(
          page.getByRole("combobox", {
            name: "Workspace ownership",
            exact: true,
          }),
        ).toHaveText("Facility workspace");
        await expect(
          page.getByText(
            "Create the workspace first, then choose the departments that can use it.",
            { exact: true },
          ),
        ).toBeVisible();
        await createButton.click();
        await expect(
          page.getByText("Enter a workspace name.", { exact: true }),
        ).toBeVisible();
        await nameField.fill("x".repeat(256));
        await createButton.click();
        await expect(
          page.getByText(
            "Use 255 characters or fewer for the workspace name.",
            { exact: true },
          ),
        ).toBeVisible();
        expect(writes).toHaveLength(0);
      });

      await test.step("Create a draft from the Ward rounds starter with a trimmed name", async () => {
        await nameField.fill(`  ${name}  `);
        await descriptionField.fill(description);
        await expect(statusField).toHaveText("Active");
        await expect(
          page.getByText(STATUS_HINTS.Active, { exact: true }),
        ).toBeVisible();
        await setStatus("Draft");
        const design = page.getByRole("region", {
          name: "Design",
          exact: true,
        });
        await expect(
          design.getByRole("heading", {
            name: "What would you like to design?",
          }),
        ).toBeVisible();
        await design
          .getByRole("button", { name: "Ward rounds", exact: true })
          .click();
        const tabs = design.getByRole("navigation", {
          name: "Tabs",
          exact: true,
        });
        for (const tab of ["Ward rounds", "Medications", "Notes", "Files"]) {
          await expect(
            tabs.getByRole("button", { name: tab, exact: true }),
          ).toBeVisible();
        }
        const created = page.waitForResponse(
          (res) =>
            new URL(res.url()).pathname === "/api/v1/workspace/" &&
            res.request().method() === "POST",
        );
        await createButton.click();
        const response = await created;
        expect(response.ok()).toBe(true);
        const body = (await response.json()) as {
          id: string;
          name: string;
          status: string;
        };
        workspaceId = body.id;
        expect(body).toMatchObject({ name, status: "draft" });
        await expectToast(page, "Workspace created");
        await expect(page).toHaveURL(
          (url) => url.pathname === `${listPath}/${body.id}/edit`,
        );
        await expect(editHeading).toContainText(name);
        await expect(saveButton).toBeDisabled();
      });

      await test.step("A new facility workspace is shared with no department yet", async () => {
        await openSettings();
        await expect(nameField).toHaveValue(name);
        await expect(
          access.getByText(
            "No departments selected. Access is limited to administrators with workspace management permission.",
            { exact: true },
          ),
        ).toBeVisible();
        await expect(
          access.getByText(
            "Access is saved separately from the configuration.",
            { exact: true },
          ),
        ).toBeVisible();
        await expect(
          access.getByRole("button", { name: "Save access", exact: true }),
        ).toBeDisabled();
      });

      await test.step("Leaving with an unsaved rename asks first, then the rename saves", async () => {
        await nameField.fill(renamed);
        await descriptionField.fill("");
        await expect(
          page.getByText("Unsaved configuration changes").first(),
        ).toBeVisible();
        const dialogMessage = new Promise<string>((resolve) =>
          page.once("dialog", (dialog) => {
            resolve(dialog.message());
            void dialog.dismiss();
          }),
        );
        await page.getByRole("link", { name: "Back", exact: true }).click();
        expect(await dialogMessage).toBe(
          "You have unsaved changes. Leave without saving?",
        );
        await expect(page).toHaveURL((url) => url.pathname.endsWith("/edit"));
        await expect(nameField).toHaveValue(renamed);
        await saveChanges();
        await expect(editHeading).toContainText(renamed);
      });

      await test.step("The list shows the draft without a description, only under Draft", async () => {
        await page.goto(listPath);
        await showListTab(page, "Draft", renamed);
        const row = page.getByRole("row").filter({ has: editLink() });
        await expect(row).toContainText(renamed);
        await expect(row).toContainText("No Description");
        await showListTab(page, "Active", renamed);
        await expect(editLink()).toHaveCount(0);
        await expect(
          page.getByText("No workspaces found", { exact: true }),
        ).toBeVisible();
        await expect(
          page.getByText("Try a different name or clear the search.", {
            exact: true,
          }),
        ).toBeVisible();
      });

      await test.step("A draft is not offered on encounters", async () => {
        await pickerOffers(false);
      });

      await test.step("Publishing makes it Active and offered in the encounter picker", async () => {
        await page.goto(`${listPath}/${workspaceId}/edit`);
        await openSettings();
        await setStatus("Active");
        await saveChanges();
        await page.reload();
        await openSettings();
        await expect(statusField).toHaveText("Active");
        await page.goto(listPath);
        await showListTab(page, "Active", renamed);
        await expect(editLink()).toBeVisible();
        await pickerOffers(true);
      });

      await test.step("Archiving moves it to Archived and out of the picker", async () => {
        await page.goto(`${listPath}/${workspaceId}/edit`);
        await openSettings();
        await setStatus("Archived");
        await saveChanges();
        await page.goto(listPath);
        await showListTab(page, "Archived", renamed);
        await expect(editLink()).toBeVisible();
        await showListTab(page, "Active", renamed);
        await expect(editLink()).toHaveCount(0);
        await pickerOffers(false);
      });

      await test.step("Delete asks first; Cancel keeps the workspace", async () => {
        await page.goto(`${listPath}/${workspaceId}/edit`);
        await expect(
          page.getByText(
            "Delete this workspace configuration when it is no longer needed.",
            { exact: true },
          ),
        ).toBeVisible();
        await page
          .getByRole("button", { name: "Delete workspace", exact: true })
          .click();
        const dialog = page.getByRole("alertdialog");
        await expect(
          dialog.getByRole("heading", { name: "Delete workspace" }),
        ).toBeVisible();
        await expect(dialog).toContainText(
          `Delete “${renamed}”? This removes its configuration and access assignments. This action cannot be undone.`,
        );
        await dialog
          .getByRole("button", { name: "Cancel", exact: true })
          .click();
        await expect(dialog).toBeHidden();
        await expect(page).toHaveURL((url) => url.pathname.endsWith("/edit"));
        expect(writes.some((request) => request.method() === "DELETE")).toBe(
          false,
        );
        expect(await findWorkspace(workspaceId!)).toBeDefined();
      });

      await test.step("Delete removes it from every status tab", async () => {
        await page
          .getByRole("button", { name: "Delete workspace", exact: true })
          .click();
        const deleted = page.waitForResponse(
          (res) =>
            res.url().endsWith(`/api/v1/workspace/${workspaceId}/`) &&
            res.request().method() === "DELETE",
        );
        await page
          .getByRole("alertdialog")
          .getByRole("button", { name: "Delete", exact: true })
          .click();
        expect((await deleted).ok()).toBe(true);
        await expectToast(page, "Workspace deleted");
        await expect(page).toHaveURL((url) => url.pathname === listPath);
        for (const status of ["Active", "Draft", "Archived"] as const) {
          await showListTab(page, status, renamed);
          await expect(
            page.getByText("No workspaces found", { exact: true }),
          ).toBeVisible();
          await expect(editLink()).toHaveCount(0);
        }
        expect(await findWorkspace(workspaceId!)).toBeUndefined();
      });
    } finally {
      if (workspaceId) await deleteWorkspace(workspaceId);
    }
  });
});
